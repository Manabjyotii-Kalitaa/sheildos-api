const mongoose = require('mongoose')
const ragDb = mongoose.connection.useDb('ragdemo')

const sopRuleSchema = new mongoose.Schema(
    {
        sourceFile: {
            type: String,
            required: true
        },
        chunkIndex: {
            type: Number,
            required: true
        },
        content: {
            type: String,
            required: true
        },
        embedding: {
            type: [Number],
            required: true
        },
        uploadedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        }
    },
    { timestamps: true }
)

module.exports = ragDb.model('SopRule', sopRuleSchema, 'sop_rules')