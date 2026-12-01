const express = require('express')
const router = express.Router()
const reportController = require('../controllers/reportController.js')
const verifyJWT = require('../middleware/verifyJWT.js')

router.use(verifyJWT)


router.route('/')
    .get(reportController.getAllReports)
    .post(reportController.createNewReport)
    .get(reportController.viewReport)
    .delete(reportController.deleteReport)

module.exports = router