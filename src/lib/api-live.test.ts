/// <reference types="node" />
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { mock } from "node:test"
import { setImmediate } from "node:timers/promises"
import type { Node } from "./api.ts"

// Capture the hook's effect before importing api.ts, without a DOM renderer.
const react = createRequire(import.meta.url)("react")
let unmount: () => void
let cpu: number | undefined
mock.method(react, "useState", () => [null, (value: unknown) => {
  if (Array.isArray(value)) cpu = (value as Node[])[0]?.metrics?.cpu
}])
mock.method(react, "useEffect", (effect: () => () => void) => { unmount = effect() })
const { useNodes } = await import("./api.ts")
function TestComponent() {
  useNodes()
  return null
}

const page = Object.assign(new EventTarget(), { hidden: false })
const visibility = (hidden: boolean) => {
  page.hidden = hidden
  page.dispatchEvent(new Event("visibilitychange"))
}
let attempts = 0
let polls = 0
let snapshots = 0
let basics = 0
const sockets: FakeSocket[] = []
class FakeSocket {
  static OPEN = 1
  static CLOSED = 3
  readyState = FakeSocket.OPEN
  onopen?: () => void
  onclose?: () => void
  onerror?: () => void
  onmessage?: (event: { data: string }) => void
  constructor() {
    if (++attempts <= 2) throw new Error("WebSocket unavailable")
    sockets.push(this)
  }
  send() { snapshots++ }
  close() {
    this.readyState = FakeSocket.CLOSED
    this.onclose?.()
  }
}
Object.assign(globalThis, {
  document: page,
  location: new URL("https://example.test/"),
  addEventListener: page.addEventListener.bind(page),
  removeEventListener: page.removeEventListener.bind(page),
  WebSocket: FakeSocket,
  fetch: async (url: string) => {
    if (url === "/api/rpc2") polls++
    if (url === "/api/nodes") basics++
    return Response.json(url === "/api/nodes" ? [] : { result: {} })
  },
})
mock.timers.enable({ apis: ["setTimeout", "setInterval"] })
TestComponent()
assert.equal(polls, 1)
mock.timers.tick(5000)
assert.equal(attempts, 2)
mock.timers.tick(5000)
assert.equal(attempts, 3)
assert.equal(polls, 4) // One immediate request and one every 3 s, even across retries.
sockets[0].onopen!()
mock.timers.tick(2000)
assert.equal(snapshots, 2)
assert.equal(polls, 5)
sockets[0].onmessage!({ data: '{"data":{"online":[],"data":{}}}' })
mock.timers.tick(3000)
assert.equal(polls, 5)

sockets[0].close()
assert.equal(polls, 6)
visibility(true)
mock.timers.tick(60_000)
assert.deepEqual([attempts, polls, basics], [3, 6, 1])
visibility(false)
assert.equal(attempts, 4)
sockets[1].onopen!()
unmount!()
visibility(false)
mock.timers.tick(60_000)
assert.deepEqual([attempts, polls, snapshots, basics], [4, 6, 4, 2])

// Pause and unmount while constructor failures still have pending reconnects.
attempts = 0
visibility(true)
TestComponent()
assert.equal(attempts, 0)
visibility(false)
page.dispatchEvent(new Event("pagehide"))
mock.timers.tick(60_000)
assert.deepEqual([attempts, polls, basics], [1, 7, 3])
page.dispatchEvent(new Event("pageshow"))
visibility(false)
unmount!()
page.dispatchEvent(new Event("pageshow"))
mock.timers.tick(60_000)
assert.deepEqual([attempts, polls, basics], [2, 8, 4])

// Two failed constructors, then two sockets that open but never send a snapshot.
attempts = basics = 0
sockets.length = 0
const requests: ((response: Response) => void)[] = []
globalThis.fetch = async (url) => {
  if (url === "/api/nodes") {
    basics++
    return Response.json([{ uuid: "test" }])
  }
  assert.equal(url, "/api/rpc2")
  return new Promise<Response>((resolve) => requests.push(resolve))
}
const respond = async (index: number) => {
  requests[index](Response.json({ result: { test: { online: true, cpu: index } } }))
  await setImmediate()
}
TestComponent()
const openTimes = [10, 22, 34]
for (let second = 0; second <= 34; second++) {
  if (second) mock.timers.tick(1000)
  assert.equal(sockets.length, openTimes.filter((t) => t <= second).length, `WS count at ${second}s`)
  if (openTimes.includes(second)) sockets.at(-1)!.onopen!()
  assert.equal(requests.length, 1 + Math.floor(second / 3), `HTTP poll count at ${second}s`)
  if (second % 3 === 0) {
    await respond(second / 3)
    assert.equal(cpu, second / 3, `HTTP update at ${second}s`)
  }
}
assert.equal(basics, 1)
for (const old of sockets.slice(0, 2)) {
  assert.equal(old.readyState, FakeSocket.CLOSED)
  assert.deepEqual([old.onopen, old.onmessage, old.onerror, old.onclose], [null, null, null, null])
}

// Same poll, reversed responses. A non-snapshot frame must leave polling active.
const current = sockets[2]
current.onmessage!({ data: '{"data":{}}' })
mock.timers.tick(5000)
assert.equal(requests.length, 14)
await respond(13)
assert.equal(cpu, 13)
await respond(12)
assert.equal(cpu, 13)

// A valid snapshot takes over, including from the HTTP request already in flight.
mock.timers.tick(3000)
assert.equal(requests.length, 15)
current.onmessage!({ data: '{"data":{"online":["test"],"data":{"test":{"cpu":99}}}}' })
assert.equal(cpu, 99)
await respond(14)
mock.timers.tick(9000)
assert.equal(cpu, 99)
assert.equal(requests.length, 15)
assert.equal(attempts, 5)

// Hide with a live socket and a pending HTTP response after another disconnect.
current.close()
mock.timers.tick(5000)
const reopened = sockets[3]
reopened.onopen!()
visibility(true)
assert.equal(reopened.readyState, FakeSocket.CLOSED)
assert.deepEqual([reopened.onopen, reopened.onmessage, reopened.onerror, reopened.onclose], [null, null, null, null])
await respond(16)
await respond(15)
const sent = snapshots
mock.timers.tick(60_000)
assert.equal(cpu, 99)
assert.deepEqual([requests.length, attempts, snapshots, basics], [17, 6, sent, 1])
unmount!()

// Initial connection opens immediately but stays silent: 12s timeout must start HTTP fallback.
page.hidden = false
attempts = 2
requests.length = 0
sockets.length = 0
TestComponent()
assert.equal(sockets.length, 1)
sockets[0].onopen!()
assert.equal(requests.length, 0)
mock.timers.tick(12_000)
assert.equal(sockets.length, 2)
assert.equal(requests.length, 1)
await respond(0)
assert.equal(cpu, 0)
unmount!()
mock.reset()
console.log("WebSocket retries, silent reconnects, ordered HTTP updates and cleanup passed")
