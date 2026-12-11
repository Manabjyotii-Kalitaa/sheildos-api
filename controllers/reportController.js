const User = require('../models/User.js')
const SecurityReport = require('../models/Securityreport.js')
const { uploadToCloudinary, cloudinary } = require('../middleware/uploadMiddleware.js')

// @desc Get all notes 
// @route GET /notes
// @access Private
const getAllReports = async (req, res) => {
    // Get all notes from MongoDB
    const securityReport = await SecurityReport.find().sort({ createdAt: -1 }).lean()

    // If no notes 
    if (!securityReport?.length) {
        // return res.status(400).json({ message: 'No reports found' })
        return res.json([])
    }

    // Add username to each note before sending the response 
    // See Promise.all with map() here: https://youtu.be/4lqJBBEpjRE 
    // You could also do this with a for...of loop
    const reportsWithUser = await Promise.all(securityReport.map(async (securityReport) => {
        const user = await User.findById(securityReport.user).lean().exec()
        return { ...securityReport, username: user?.username || 'Unknown' }
    }))

    res.json(reportsWithUser)
}

// @desc Create new note
// @route POST /notes
// @access Private
const createNewReport = async (req, res) => {
    const { user, title, text } = req.body

    // Confirm data
    if (!user || !title || !text) {
        return res.status(400).json({ message: 'All fields are required' })
    }

    // 1. Upload up to 2 images to Cloudinary (if attached)
    const uploadedImages = []
    if (req.files?.images) {
        for (const file of req.files.images.slice(0, 2)) {
            const result = await uploadToCloudinary(file.buffer, 'shieldos/reports', 'image')
            uploadedImages.push({
                url: result.secure_url,
                public_id: result.public_id
            })
        }
    }

    // 2. Upload 1 PDF to Cloudinary (if attached)
    let uploadedPdf = null
    if (req.files?.pdf?.[0]) {
        const pdfFile = req.files.pdf[0]
        const result = await uploadToCloudinary(pdfFile.buffer, 'shieldos/reports', 'raw')
        uploadedPdf = {
            url: result.secure_url,
            public_id: result.public_id,
            name: pdfFile.originalname
        }
    }

    // 3. Save text + uploaded file URLs together in MongoDB
    const securityReport = await SecurityReport.create({
        user,
        title,
        text,
        images: uploadedImages,
        pdf: uploadedPdf
    })

    // Create and store the new user 

    if (securityReport) { // Created 
        return res.status(201).json({ message: 'New report created' })
    } else {
        return res.status(400).json({ message: 'Invalid report received' })
    }

}


// // @desc Update a note
// // @route PATCH /notes
// // @access Private
const viewReport = async (req, res) => {
    // const { id } = req.body
    // // Confirm note exists to update
    // const securityReport = await SecurityReport.findById(id).exec()

    // if (!securityReport) {
    //     return res.status(400).json({ message: 'Report not found' })
    // }

    const id = req.params?.id || req.body?.id

    if (!id) {
        return res.status(400).json({ message: 'Report ID required' })
    }

    const securityReport = await SecurityReport.findById(id).lean().exec()

    if (!securityReport) {
        return res.status(404).json({ message: 'Report not found' })
    }

    const user = await User.findById(securityReport.user).lean().exec()

    res.json({ ...securityReport, username: user?.username || 'Unknown' })

}

// // @desc Delete a note
// // @route DELETE /notes
// // @access Private
const deleteReport = async (req, res) => {

    if (!req.roles?.includes('Securityofficer')) {
        return res.status(403).json({ message: 'Forbidden' })
    }

    const { id } = req.body

    // Confirm data
    if (!id) {
        return res.status(400).json({ message: 'report ID required' })
    }

    // Confirm note exists to delete 
    const securityReport = await SecurityReport.findById(id).exec()

    if (!securityReport) {
        return res.status(400).json({ message: 'report not found' })
    }

    // Clean up attached images from Cloudinary
    if (securityReport.images?.length > 0) {
        for (const img of securityReport.images) {
            if (img.public_id) {
                await cloudinary.uploader.destroy(img.public_id)
            }
        }
    }

    // Clean up attached PDF from Cloudinary
    if (securityReport.pdf?.public_id) {
        await cloudinary.uploader.destroy(securityReport.pdf.public_id, { resource_type: 'raw' })
    }

    const result = await securityReport.deleteOne()

    const reply = `Task '${result.title}' with ID ${result._id} deleted`

    res.json(reply)
}

module.exports = {
    getAllReports,
    createNewReport,
    viewReport,
    deleteReport
}