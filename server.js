require('dotenv').config()
const express = require('express')
const app = express()
const path = require('path')
const { logger, logEvents } = require('./middleware/logger.js')
const cors = require('cors')
const corsOptions = require('./config/corsOptions.js')
const errorHandler = require('./middleware/errorHandler.js')
const cookieParser = require('cookie-parser')
const connectDB = require('./config/connectDb.js')
const mongoose = require('mongoose')


const PORT = process.env.PORT || 3500

connectDB()

app.use(logger)

app.use(cors(corsOptions))

app.use(express.json()) // built in middleware

app.use(cookieParser())

app.use('/', express.static(path.join(__dirname, 'public'))) // app.use(express.static('public')) -- anotherway

app.use('/', require('./routes/root.js'))
app.use('/ai', require('./routes/aiRoutes.js'))
app.use('/auth', require('./routes/authRoutes.js'))
app.use('/securities', require('./routes/userRoutes.js'))
app.use('/tasks', require('./routes/assignedtaskRoutes.js'))
app.use('/reports', require('./routes/reportRoutes.js'))
app.use('/sop', require('./routes/sopRoutes'))

app.all(/(.*)/, (req, res) => {
    res.status(404)
    if (req.accepts('html')) {
        res.sendFile(path.join(__dirname, 'views', '404.html'))
    } else if (req.accepts('json')) {
        res.json({ message: '404 Not Found' })
    } else {
        res.type('txt').send('404 Not Found')
    }
})

app.use(errorHandler)

mongoose.connection.once('open', () => {
    console.log('Connected to MongoDB')
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`))
})

mongoose.connection.on('error', err => {
    console.log(err)
    logEvents(`${err.no}: ${err.code}\t${err.syscall}\t${err.hostname}`, 'mongoErrLog.log')
})