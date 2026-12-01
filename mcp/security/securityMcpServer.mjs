import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import mongoose from 'mongoose'
import dotenv from 'dotenv'
import path from 'path'
import { fileURLToPath } from 'url'
import Task from '../../models/Assignedtask.js'
import Report from '../../models/Securityreport.js'
import User from '../../models/User.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '../../.env'), quiet: true })

await mongoose.connect(process.env.DATABASE_URI, {
    serverSelectionTimeoutMS: 5000,
})

const server = new McpServer({
    name: 'security-report-mcp',
    version: '1.0.0',
})

const findUserByUsernameCI = async (username) => {
    if (!username) return null
    const escaped = String(username).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return User.findOne({ username: new RegExp(`^${escaped}$`, 'i') }).lean()
}

// Tool 1: List Tasks (All for Securityofficer; own assigned tasks only for others)
server.registerTool(
    'list_tasks',
    {
        description: 'Get tasks (all tasks for Securityofficer; only own assigned tasks for other roles)',
        inputSchema: {
            callerRole: z.string(),
            callerUsername: z.string(),
            status: z.enum(['all', 'open', 'completed']).optional().default('all'),
        },
    },
    async ({ callerRole, callerUsername, status }) => {
        const filter =
            status === 'open'
                ? { completed: false }
                : status === 'completed'
                ? { completed: true }
                : {}

        if (callerRole !== 'Securityofficer') {
            const currentUser = await findUserByUsernameCI(callerUsername)
            if (!currentUser) {
                return { content: [{ type: 'text', text: '[]' }] }
            }
            filter.user = currentUser._id
        }

        const tasks = await Task.find(filter).lean()

        const enriched = await Promise.all(
            tasks.map(async (t) => {
                const user = await User.findById(t.user).lean()
                return {
                    ticket: t.ticket,
                    title: t.title,
                    text: t.text,
                    completed: t.completed,
                    assignedTo: user?.username || 'Unassigned',
                }
            })
        )

        return {
            content: [{ type: 'text', text: JSON.stringify(enriched, null, 2) }],
        }
    }
)

// Tool 2: Create Task (Securityofficer ONLY)
server.registerTool(
    'create_task',
    {
        description: 'Assign a new task to a security user (Securityofficer role required)',
        inputSchema: {
            callerRole: z.string(),
            assignedUsername: z.string(),
            title: z.string(),
            text: z.string(),
        },
    },
    async ({ callerRole, assignedUsername, title, text }) => {
        if (callerRole !== 'Securityofficer') {
            return {
                content: [
                    {
                        type: 'text',
                        text: 'Permission denied: Only Securityofficer users can assign new tasks.',
                    },
                ],
            }
        }

        const targetUser = await findUserByUsernameCI(assignedUsername)
        if (!targetUser) {
            return {
                content: [{ type: 'text', text: `User "${assignedUsername}" not found.` }],
            }
        }

        const newTask = await Task.create({
            user: targetUser._id,
            title: title.trim(),
            text: text.trim(),
        })

        return {
            content: [
                {
                    type: 'text',
                    text: `Task #${newTask.ticket} "${newTask.title}" assigned to ${targetUser.username}.`,
                },
            ],
        }
    }
)

// Tool 3: List Reports (All for Securityofficer; own created reports only for others)
server.registerTool(
    'list_reports',
    {
        description: 'Fetch security reports (all for Securityofficer; only own reports for other roles)',
        inputSchema: {
            callerRole: z.string(),
            callerUsername: z.string(),
            limit: z.number().optional().default(10),
        },
    },
    async ({ callerRole, callerUsername, limit }) => {
        let filter = {}

        if (callerRole !== 'Securityofficer') {
            const currentUser = await findUserByUsernameCI(callerUsername)
            if (!currentUser) {
                return { content: [{ type: 'text', text: '[]' }] }
            }
            const escaped = currentUser.username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            filter = {
                $or: [
                    { user: currentUser._id },
                    { username: new RegExp(`^${escaped}$`, 'i') },
                    { createdBy: new RegExp(`^${escaped}$`, 'i') },
                ],
            }
        }

        const reports = await Report.find(filter).sort({ createdAt: -1 }).limit(limit).lean()
        return {
            content: [{ type: 'text', text: JSON.stringify(reports, null, 2) }],
        }
    }
)

// Tool 4: List Users (Securityofficer ONLY)
server.registerTool(
    'list_users',
    {
        description: 'Get a list of all users and their roles (Securityofficer role required)',
        inputSchema: {
            callerRole: z.string(),
        },
    },
    async ({ callerRole }) => {
        if (callerRole !== 'Securityofficer') {
            return {
                content: [
                    {
                        type: 'text',
                        text: 'Permission denied: Only Securityofficer users can view the users list.',
                    },
                ],
            }
        }

        const users = await User.find().select('-password').lean()
        const formatted = users.map((u) => ({
            username: u.username,
            roles: u.roles,
            active: u.active,
        }))

        return {
            content: [{ type: 'text', text: JSON.stringify(formatted, null, 2) }],
        }
    }
)

const transport = new StdioServerTransport()
await server.connect(transport)