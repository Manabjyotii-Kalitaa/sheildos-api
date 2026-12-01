const User = require('../models/User.js')
const AssignedTask = require('../models/Assignedtask.js')

// @desc Get all notes 
// @route GET /notes
// @access Private
const getAllTasks = async (req, res) => {
    // Get all notes from MongoDB
    const assignedTask = await AssignedTask.find().sort({ createdAt: -1 }).lean()

    // If no notes 
    if (!assignedTask?.length) {
        return res.status(400).json({ message: 'No Tasks found' })
    }

    // Add username to each note before sending the response 
    // See Promise.all with map() here: https://youtu.be/4lqJBBEpjRE 
    // You could also do this with a for...of loop
    const tasksWithUser = await Promise.all(assignedTask.map(async (assignedTask) => {
        const user = await User.findById(assignedTask.user).lean().exec()
        return { ...assignedTask, username: user.username }
    }))

    res.json(tasksWithUser)
}

// @desc Create new note
// @route POST /notes
// @access Private
const createNewTask = async (req, res) => {
    const { user, title, text } = req.body

    // Confirm data
    if (!user || !title || !text) {
        return res.status(400).json({ message: 'All fields are required' })
    }

    // Check for duplicate title
    const duplicate = await AssignedTask.findOne({ title }).collation({ locale: 'en', strength: 2 }).lean().exec()

    if (duplicate) {
        return res.status(409).json({ message: 'Duplicate task title' })
    }

    // Create and store the new user 
    const assignedTask = await AssignedTask.create({ user, title, text, completed: false, completedAt: null})

    if (assignedTask) { // Created 
        return res.status(201).json({ message: 'New task created' })
    } else {
        return res.status(400).json({ message: 'Invalid task data received' })
    }

}


// @desc Update a note
// @route PATCH /notes
// @access Private
const updateTask = async (req, res) => {
    const { id, user, title, text, completed } = req.body

    // Confirm data
    if (!id || !user || !title || !text || typeof completed !== 'boolean') {
        return res.status(400).json({ message: 'All fields are required' })
    }

    // Confirm note exists to update
    const assignedTask = await AssignedTask.findById(id).exec()

    if (!assignedTask) {
        return res.status(400).json({ message: 'task not found' })
    }

    // Enforce: only the user to whom the task is assigned can change completion status
    if (completed !== assignedTask.completed) {
        const assignedUser = await User.findById(assignedTask.user).lean().exec()

        if (!assignedUser || assignedUser.username !== req.user) {
            return res.status(403).json({
                message: 'Only the assigned user can mark this task as completed'
            })
        }

        assignedTask.completed = completed
    }

    // Check for duplicate title
    // const duplicate = await AssignedTask.findOne({ title }).collation({ locale: 'en', strength: 2 }).lean().exec()

    // Allow renaming of the original note 
    // if (duplicate && duplicate?._id.toString() !== id) {
    //     return res.status(409).json({ message: 'Duplicate note title' })
    // }

    assignedTask.user = user
    assignedTask.title = title
    assignedTask.text = text

    const updatedTask = await assignedTask.save()

    res.json(`'${updatedTask.title}' updated`)
}

// @desc Delete a note
// @route DELETE /notes
// @access Private
const deleteTask = async (req, res) => {
    
    if (!req.roles?.includes('Securityofficer')) {
        return res.status(403).json({ message: 'Forbidden' })
    }
    const { id } = req.body

    // Confirm data
    if (!id) {
        return res.status(400).json({ message: 'Note ID required' })
    }

    // Confirm note exists to delete 
    const assignedTask = await AssignedTask.findById(id).exec()

    if (!assignedTask) {
        return res.status(400).json({ message: 'Note not found' })
    }

    const result = await assignedTask.deleteOne()

    const reply = `Task '${result.title}' with ID ${result._id} deleted`

    res.json(reply)
}

module.exports = {
    getAllTasks,
    createNewTask,
    updateTask,
    deleteTask
}