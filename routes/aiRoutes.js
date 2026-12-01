const express = require('express')
const path = require('path')
const verifyJWT = require('../middleware/verifyJWT.js')

const router = express.Router()

router.use(verifyJWT)

const generateWithRetry = async (
    ai,
    params,
    models = ['gemini-3.8-flash', 'gemini-3.5-flash-lite']
) => {
    let lastError
    for (const model of models) {
        for (let attempt = 1; attempt <= 2; attempt++) {
            try {
                return await ai.models.generateContent({ ...params, model })
            } catch (err) {
                lastError = err
                if (err?.status === 404) break
                const isTransient = err?.status === 503 || err?.status === 429
                if (!isTransient) throw err
                console.warn(`[AI] ${model} busy (attempt ${attempt}, status ${err.status}). Retrying...`)
                await new Promise((r) => setTimeout(r, attempt * 1000))
            }
        }
    }
    throw lastError
}

router.post('/chat', async (req, res) => {
    const { message } = req.body
    if (!message) {
        return res.status(400).json({ message: 'Please enter a message.' })
    }

    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
    const { GoogleGenAI, mcpToTool } = await import('@google/genai')

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })

    const transport = new StdioClientTransport({
        command: 'node',
        args: [path.join(__dirname, '../mcp/security/securityMcpServer.mjs')],
        env: { ...process.env },
    })

    const mcpClient = new Client({
        name: 'security-dashboard-client',
        version: '1.0.0',
    })

    try {
        await mcpClient.connect(transport)

        const callerRole = req.roles?.includes('Securityofficer') ? 'Securityofficer' : 'Security'
        const systemInstruction = `You are the Security Report Dashboard Assistant.
Current logged-in user: ${req.user} (Role: ${callerRole}).
When calling create_task, always pass callerRole="${callerRole}". Keep answers concise and actionable.`

        const response = await generateWithRetry(ai, {
            contents: message,
            config: {
                systemInstruction,
                tools: [mcpToTool(mcpClient)],
            },
        })

        // Sync other open dashboard windows if Socket.IO is attached
        req.app.get('io')?.emit('invalidateTag', 'AssignedTask')
        req.app.get('io')?.emit('invalidateTag', 'Securityreport')

        res.json({ reply: response.text || 'Done.' })
    } catch (err) {
        // Log full technical error only in backend terminal
        console.error('MCP Chat Error:', err)

        // Never send raw JSON or internal API strings to the frontend user
        const isBusy = err?.status === 503 || err?.status === 429
        const status = isBusy ? 503 : 500
        const userSafeMessage = isBusy
            ? 'The assistant is currently busy. Please try again in a few seconds.'
            : 'Unable to process your request right now. Please try again shortly.'

        res.status(status).json({ message: userSafeMessage })
    } finally {
        await mcpClient.close().catch(() => {})
        await transport.close().catch(() => {})
    }
})

module.exports = router