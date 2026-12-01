const User = require('../models/User.js')
const SecurityReport = require('../models/Securityreport.js')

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

    // Check for duplicate title
    // const duplicate = await AssignedTask.findOne({ title }).collation({ locale: 'en', strength: 2 }).lean().exec()

    // if (duplicate) {
    //     return res.status(409).json({ message: 'Duplicate note title' })
    // }

    // Create and store the new user 
    const securityReport = await SecurityReport.create({ user, title, text })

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