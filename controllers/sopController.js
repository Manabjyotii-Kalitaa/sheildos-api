const pdfParse = require('pdf-parse')
const { GoogleGenAI } = require('@google/genai')
const OpenAI = require('openai')
const SopRule = require('../models/SopRule.js')
const SecurityReport = require('../models/Securityreport.js')

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
const openai = process.env.OPENAI_API_KEY
    ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
    : null

// Current models (December 2026)
const GEMINI_EMBED_MODEL = 'gemini-embedding-001'
const GEMINI_AUDIT_MODEL = 'gemini-3.5-flash-lite'
const OPENAI_EMBED_MODEL = 'text-embedding-3-small'
const OPENAI_AUDIT_MODEL = 'gpt-4o-mini'

// Helper: Split extracted PDF text into overlapping chunks
const chunkText = (text, chunkSize = 800, overlap = 150) => {
    const cleaned = text.replace(/\s+/g, ' ').trim()
    const chunks = []
    let start = 0
    while (start < cleaned.length) {
        chunks.push(cleaned.slice(start, start + chunkSize))
        start += chunkSize - overlap
    }
    return chunks
}

// Helper: Detect busy / rate-limit / temporary server errors
const isTransientError = (err) => {
    const status = err?.status || err?.statusCode || err?.code
    const msg = (err?.message || '').toLowerCase()
    return (
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('overloaded') ||
        msg.includes('resource exhausted') ||
        msg.includes('rate limit') ||
        msg.includes('unavailable')
    )
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Helper: Generate 768-dimension embedding (retries Gemini if busy; optional OpenAI fallback)
const getEmbedding = async (text, preferredProvider = 'gemini') => {
    if (preferredProvider === 'gemini') {
        for (let attempt = 1; attempt <= 3; attempt++) {
            try {
                const response = await ai.models.embedContent({
                    model: GEMINI_EMBED_MODEL,
                    contents: text,
                    config: { outputDimensionality: 768 }
                })
                return { values: response.embeddings[0].values, provider: 'gemini' }
            } catch (err) {
                if (isTransientError(err) && attempt < 3) {
                    await sleep(attempt * 1000)
                    continue
                }
                throw err
            }
        }
    }

    if (!openai) {
        throw new Error('OpenAI fallback key is not configured')
    }

    const res = await openai.embeddings.create({
        model: OPENAI_EMBED_MODEL,
        input: text,
        dimensions: 768
    })
    return { values: res.data[0].embedding, provider: 'openai' }
}

// Helper: Generate Structured JSON Audit Report (Gemini primary -> OpenAI fallback)
const generateAuditWithFallback = async (prompt) => {
    let rawText = ''

    try {
        const response = await ai.models.generateContent({
            model: GEMINI_AUDIT_MODEL,
            contents: prompt,
            config: {
                responseMimeType: 'application/json'
            }
        })
        rawText = response.text
    } catch (geminiErr) {
        if (!openai || !isTransientError(geminiErr)) {
            throw geminiErr
        }

        console.warn(
            `Gemini busy (${geminiErr.message}). Falling back to OpenAI (${OPENAI_AUDIT_MODEL})...`
        )

        const completion = await openai.chat.completions.create({
            model: OPENAI_AUDIT_MODEL,
            response_format: { type: 'json_object' },
            messages: [
                {
                    role: 'system',
                    content:
                        'You are a strict industrial security compliance auditor for ShieldOS. Respond strictly in valid JSON.'
                },
                { role: 'user', content: prompt }
            ],
            temperature: 0.2
        })

        rawText = completion.choices[0]?.message?.content || '{}'
    }

    const cleanedJson = rawText.replace(/```json|```/gi, '').trim()
    const parsed = JSON.parse(cleanedJson)

    return {
        complianceStatus: parsed.complianceStatus || 'NON-COMPLIANT',
        violations: Array.isArray(parsed.violations) ? parsed.violations : []
    }
}

// @desc Upload & index an SOP PDF (Officer only)
// @route POST /sop/upload
// @access Private (Securityofficer)
const uploadSopPdf = async (req, res) => {
    if (!req.roles?.includes('Securityofficer')) {
        return res.status(403).json({ message: 'Forbidden: Security Officers only' })
    }

    if (!req.file) {
        return res.status(400).json({ message: 'Please attach an SOP PDF file' })
    }

    if (req.file.mimetype !== 'application/pdf') {
        return res.status(400).json({ message: 'Only PDF files are allowed for SOPs' })
    }

    const parsed = await pdfParse(req.file.buffer)
    const chunks = chunkText(parsed.text)

    if (!chunks.length) {
        return res.status(400).json({ message: 'Could not extract readable text from this PDF' })
    }

    let activeProvider = 'gemini'
    const docsToInsert = []

    for (let i = 0; i < chunks.length; i++) {
        try {
            const { values } = await getEmbedding(chunks[i], activeProvider)
            docsToInsert.push({
                sourceFile: req.file.originalname,
                chunkIndex: i,
                content: chunks[i],
                embedding: values,
                embeddingProvider: activeProvider,
                uploadedBy: req.userId || null
            })
        } catch (err) {
            if (i === 0 && activeProvider === 'gemini' && openai && isTransientError(err)) {
                activeProvider = 'openai'
                const { values } = await getEmbedding(chunks[i], 'openai')
                docsToInsert.push({
                    sourceFile: req.file.originalname,
                    chunkIndex: i,
                    content: chunks[i],
                    embedding: values,
                    embeddingProvider: 'openai',
                    uploadedBy: req.userId || null
                })
            } else {
                throw err
            }
        }
    }

    await SopRule.deleteMany({})
    await SopRule.insertMany(docsToInsert)

    return res.status(201).json({
        message: `SOP "${req.file.originalname}" indexed successfully (${docsToInsert.length} rule chunks via ${activeProvider}).`
    })
}

// @desc Audit a Security Report against indexed SOP rules (Officer only)
// @route POST /sop/audit/:id
// @access Private (Securityofficer)
const auditReportWithSop = async (req, res) => {
    if (!req.roles?.includes('Securityofficer')) {
        return res.status(403).json({ message: 'Forbidden: Security Officers only' })
    }

    const { id } = req.params
    const report = await SecurityReport.findById(id).lean().exec()

    if (!report) {
        return res.status(404).json({ message: 'Security report not found' })
    }

    const sampleSop = await SopRule.findOne().lean().exec()
    if (!sampleSop) {
        return res.status(400).json({
            message: 'No SOP PDF uploaded yet. Please upload an SOP from the Dashboard first.'
        })
    }

    // 1. Embed query using the same provider that indexed the active SOP
    const indexedProvider = sampleSop.embeddingProvider || 'gemini'
    const queryText = `Incident Title: ${report.title}\nReport Details: ${report.text}`
    const { values: queryVector } = await getEmbedding(queryText, indexedProvider)

    // 2. Retrieve top 6 matching SOP sections from MongoDB Atlas Vector Search
    const matchedRules = await SopRule.aggregate([
        {
            $vectorSearch: {
                index: 'vector_index',
                path: 'embedding',
                queryVector,
                numCandidates: 50,
                limit: 6
            }
        },
        {
            $project: {
                _id: 0,
                sourceFile: 1,
                content: 1,
                score: { $meta: 'vectorSearchScore' }
            }
        }
    ])

    if (!matchedRules.length) {
        return res.status(400).json({
            message:
                'Vector search returned 0 SOP rules. Ensure "vector_index" (768 dimensions, cosine) is Active on the "sop_rules" collection in MongoDB Atlas.'
        })
    }

    const sopContext = matchedRules
        .map((r, idx) => `[SOP Excerpt ${idx + 1} - ${r.sourceFile}]: ${r.content}`)
        .join('\n\n')

    // 3. Generate structured 3-column audit data (No Recommended Officer Action)
    const prompt = `Evaluate the following Security Incident Report strictly against the retrieved Standard Operating Procedure (SOP) rules.

RETRIEVED SOP RULES:
${sopContext}

SECURITY REPORT (#${report.ticket}):
Title: ${report.title}
Details: ${report.text}

Return ONLY a valid JSON object with this exact schema (do NOT include recommended officer actions):
{
  "complianceStatus": "COMPLIANT" | "PARTIALLY COMPLIANT" | "NON-COMPLIANT",
  "violations": [
    {
      "violationType": "Category name (e.g., Workers & Labor Violation, Road Safety Violation, Entry Protocol Violation, Behavioral/Harassment Violation, Animal Safety Violation)",
      "sopRuleReference": "Exact SOP clause ID & heading from the retrieved SOP (e.g., SOP-2.1 Mandatory Personal Protective Equipment)",
      "ruleDescription": "Clear explanation of the violated SOP rule and how the incident breached it"
    }
  ]
}

If the report is fully COMPLIANT with no violations, return "violations": [].`

    const audit = await generateAuditWithFallback(prompt)

    return res.json({
        ticket: report.ticket,
        sourceFile: matchedRules[0]?.sourceFile || sampleSop.sourceFile,
        complianceStatus: audit.complianceStatus,
        violations: audit.violations
    })
}

module.exports = { uploadSopPdf, auditReportWithSop }