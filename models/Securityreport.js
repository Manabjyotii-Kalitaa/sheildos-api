const mongoose = require('mongoose')

const counterreportSchema = new mongoose.Schema({
    _id: { type: String, required: true },
    seq: { type: Number, default: 99 },
});
const Counterreport =
    mongoose.models.Counterreport || mongoose.model('Counterreport', counterreportSchema);

const reportSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
            ref: 'User'
        },
        ticket: {
            type: Number,
            unique: true,
            index: true,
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
        images: [
            {
                url: { type: String, required: true },
                public_id: { type: String, required: true }
            }
        ],
        pdf: {
            url: { type: String },
            public_id: { type: String },
            name: { type: String }
        }
    },
    {
        timestamps: true
    }
)

reportSchema.pre('save', async function () {
    if (!this.isNew || this.ticket !== undefined) return;

    // Ensure the counter starts at 499 on first creation so the first task gets 500
    await Counterreport.findOneAndUpdate(
        { _id: 'ticketNums' },
        { $setOnInsert: { seq: 99 } },
        { upsert: true }
    );

    const counter = await Counterreport.findOneAndUpdate(
        { _id: 'ticketNums' },
        { $inc: { seq: 1 } },
        { returnDocument: 'after' }
    );

    this.ticket = counter.seq;
});

module.exports = mongoose.model('Securityreport', reportSchema)