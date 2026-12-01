const express = require('express')
const router = express.Router()
const assignedtasksController = require('../controllers/assignedtasksController.js')
const verifyJWT = require('../middleware/verifyJWT.js')

router.use(verifyJWT)



router.route('/')
    .get(assignedtasksController.getAllTasks)
    .post(assignedtasksController.createNewTask)
    .patch(assignedtasksController.updateTask)
    .delete(assignedtasksController.deleteTask)

module.exports = router
    