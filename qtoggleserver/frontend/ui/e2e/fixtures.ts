import {spawn} from 'node:child_process'
import type {ChildProcess} from 'node:child_process'
import {closeSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'

import type {BrowserContextOptions} from '@playwright/test'
import {expect, test as base} from '@playwright/test'

import {login} from './setup'

export {expect}

export interface Slave {
    /** The slave server's root URL. */
    url: string
    /** Its API URL. */
    api: string
    port: number
}

interface Servers {
    url: string
    slave: Slave
    /** Log files of the main and the slave server. */
    logs: {main: string, slave: string}
}

function fileSize(path: string): number {
    try {
        return statSync(path).size
    }
    catch {
        return 0
    }
}

/** What was written to a file after `offset`. */
function readFrom(path: string, offset: number): string {
    const size = fileSize(path)
    if (size <= offset) {
        return ''
    }
    const buffer = Buffer.alloc(size - offset)
    const fd = openSync(path, 'r')
    try {
        readSync(fd, buffer, 0, buffer.length, offset)
    }
    finally {
        closeSync(fd)
    }

    return buffer.toString('utf8')
}

type StorageState = Exclude<BrowserContextOptions['storageState'], string | undefined>

const FIRST_PORT = 8900
const START_TIMEOUT = 60000

interface Started {
    process: ChildProcess
    logPath: string
}

/** Write a config made from `template` with the port, the data file and `@DIR@` replaced. */
function makeConfig(template: string, dir: string, name: string, port: number): string {
    const text = readFileSync(template, 'utf8')
    // A change that needs a reboot would reboot the machine that runs the tests.
    if (!/reboot_cmd = "true"/.test(text)) {
        throw new Error(`${template} must set system.reboot_cmd to "true"`)
    }
    const config = text
        .replace(/port = \d+/, `port = ${port}`)
        .replace(/@DIR@/g, dir)
        .replace(/file_path = "[^"]*"/, `file_path = "${join(dir, `${name}-data.json`)}"`)
    const path = join(dir, `${name}.conf`)
    writeFileSync(path, config)

    return path
}

function start(dir: string, name: string, template: string, port: number): Started {
    const command = process.env.QTOGGLESERVER ?? '../../../.venv/bin/qtoggleserver'
    const logPath = join(dir, `${name}.log`)
    const log = openSync(logPath, 'w')
    const pythonPath = [resolve('e2e/fixtures'), process.env.PYTHONPATH].filter(Boolean).join(':')
    // A fake `reboot` comes first, in case something still calls the real one.
    const path = `${resolve('e2e/fixtures/fake-bin')}:${process.env.PATH}`
    const env = {...process.env, PYTHONPATH: pythonPath, PATH: path}
    const child = spawn(command, ['-c', makeConfig(template, dir, name, port)], {env, stdio: ['ignore', log, log]})
    closeSync(log)

    return {process: child, logPath}
}

async function waitUntilUp(started: Started, url: string): Promise<void> {
    const deadline = Date.now() + START_TIMEOUT
    while (Date.now() < deadline) {
        if (started.process.exitCode != null) {
            break
        }
        try {
            if ((await fetch(url)).ok) {
                return
            }
        }
        catch {
            // Not listening yet.
        }
        await new Promise(resolve => setTimeout(resolve, 100))
    }
    const output = readFileSync(started.logPath, 'utf8')
    throw new Error(`The test server did not start at ${url}. Its output:\n${output}`)
}

async function stop(started: Started): Promise<void> {
    const child = started.process
    if (child.exitCode != null) {
        return
    }
    const exited = new Promise(resolve => child.once('exit', resolve))
    child.kill('SIGTERM')
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000)
    await exited
    clearTimeout(timer)
}

/**
 * Each worker runs its own main server and slave server, so test files never share data. The ports come from
 * the worker's parallel index, which is reused when a worker restarts.
 */
export const test = base.extend<{slave: Slave, serverLogs: void}, {servers: Servers, adminState: StorageState}>({
    servers: [async ({}, use, workerInfo) => {
        const dir = mkdtempSync(join(tmpdir(), `qtoggle-e2e-${workerInfo.parallelIndex}-`))
        const port = FIRST_PORT + 2 * workerInfo.parallelIndex
        const slavePort = port + 1
        const slaveUrl = `http://127.0.0.1:${slavePort}`
        const main = start(dir, 'main', 'e2e/server.conf', port)
        const slave = start(dir, 'slave', 'e2e/slave.conf', slavePort)
        try {
            await Promise.all([
                waitUntilUp(main, `http://127.0.0.1:${port}/ui/`),
                waitUntilUp(slave, `${slaveUrl}/api/device`)
            ])
            await use({
                url: `http://127.0.0.1:${port}`,
                slave: {url: slaveUrl, api: `${slaveUrl}/api`, port: slavePort},
                logs: {main: main.logPath, slave: slave.logPath}
            })
        }
        finally {
            await Promise.all([stop(main), stop(slave)])
            rmSync(dir, {recursive: true, force: true})
        }
    }, {scope: 'worker', timeout: START_TIMEOUT + 10000}],

    // The admin has no password, so one real login per worker gives every test a logged-in browser.
    adminState: [async ({browser, servers}, use) => {
        const context = await browser.newContext({baseURL: servers.url})
        await login(await context.newPage())
        const state = await context.storageState()
        await context.close()
        await use(state)
    }, {scope: 'worker'}],

    baseURL: async ({servers}, use) => {
        await use(servers.url)
    },
    storageState: async ({adminState}, use) => {
        await use(adminState)
    },
    slave: async ({servers}, use) => {
        await use(servers.slave)
    },

    // The servers' logs go away with the worker, so a failed test keeps what they logged during it.
    serverLogs: [async ({servers}, use, testInfo) => {
        const start = {main: fileSize(servers.logs.main), slave: fileSize(servers.logs.slave)}
        await use()
        if (testInfo.status === testInfo.expectedStatus) {
            return
        }
        for (const name of ['main', 'slave'] as const) {
            const text = readFrom(servers.logs[name], start[name])
            if (text) {
                await testInfo.attach(`${name} server log`, {body: text, contentType: 'text/plain'})
                if (process.env.CI) {
                    console.log(`--- ${name} server log for "${testInfo.title}" ---\n${text}`)
                }
            }
        }
    }, {auto: true}]
})

/** Use in a spec to start without a login, for tests that log in themselves. */
export const LOGGED_OUT = {cookies: [], origins: []}
