const express = require('express')
const router = express.Router()
const sopController = require('../controllers/sopController.js')
const verifyJWT = require('../middleware/verifyJWT.js')
const { upload } = require('../middleware/uploadMiddleware.js')

router.use(verifyJWT)

router.post('/upload', upload.single('sopPdf'), sopController.uploadSopPdf)
router.post('/audit/:id', sopController.auditReportWithSop)

module.exports = router