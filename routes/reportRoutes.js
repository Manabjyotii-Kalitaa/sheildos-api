const express = require('express')
const router = express.Router()
const reportController = require('../controllers/reportController.js')
const verifyJWT = require('../middleware/verifyJWT.js')
const { upload } = require('../middleware/uploadMiddleware.js')

router.use(verifyJWT)
const reportUploads = upload.fields([
    { name: 'images', maxCount: 2 },
    { name: 'pdf', maxCount: 1 }
])


router.route('/')
    .get(reportController.getAllReports)
    .post(reportUploads, reportController.createNewReport)
    .get(reportController.viewReport)
    .delete(reportController.deleteReport)

module.exports = router