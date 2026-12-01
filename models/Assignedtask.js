const mongoose = require('mongoose')
// const AutoIncrement = require('mongoose-sequence')(mongoose)
// Counter schema to store the sequence number in MongoDB
const counterSchema = new mongoose.Schema({
    _id: { type: String, required: true },
    seq: { type: Number, default: 499 },
});
const Counter =
    mongoose.models.Counter || mongoose.model('Counter', counterSchema);

const taskSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
            ref: 'User'
        },
        ticket: {
            type: Number,
            unique: true,
            index: true
        },
        title: {
            type: String,
            required: true,
            maxlength: [80, 'Title cannot exceed 80 characters']
        },
        text: {
            type: String,
            required: true,
            maxlength: [2000, 'Text cannot exceed 2000 characters']
        },
        completed: {
            type: Boolean,
            default: false
        }
    },
    {
        timestamps: true
    }
)

// Automatically sets `ticket` to 500 on the first task, then 501, 502, ...
taskSchema.pre('save', async function () {
    if (!this.isNew || this.ticket !== undefined) return;

    // Ensure the counter starts at 499 on first creation so the first task gets 500
    await Counter.findOneAndUpdate(
        { _id: 'ticketNums' },
        { $setOnInsert: { seq: 499 } },
        { upsert: true }
    );

    const counter = await Counter.findOneAndUpdate(
        { _id: 'ticketNums' },
        { $inc: { seq: 1 } },
        { returnDocument: 'after' }
    );

    this.ticket = counter.seq;
});

module.exports = mongoose.model('Assignedtask', taskSchema)