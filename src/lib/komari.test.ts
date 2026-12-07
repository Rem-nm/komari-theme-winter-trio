import assert from "node:assert/strict"
import test from "node:test"

import {
  idOfUuid,
  mergeKomariNodes,
  normalizeBillingCycle,
  normalizeCurrency,
  regionToIso,
  transformLoadRecords,
  transformPingRecords,
  uuidOfId,
} from "./komari.ts"

test("UUID 与数字 ID 稳定互转", () => {
  const uuid = "550e8400-e29b-41d4-a716-446655440000"
  const id = idOfUuid(uuid)
  assert.ok(Number.isInteger(id) && id > 0)
  assert.equal(idOfUuid(uuid), id)
  assert.equal(uuidOfId(id), uuid)
})

test("Emoji 国旗与地区代码转 ISO 3166-1 alpha-2", () => {
  assert.equal(regionToIso("🇺🇸"), "US")
  assert.equal(regionToIso("🇭🇰"), "HK")
  assert.equal(regionToIso("🇨🇦"), "CA")
  assert.equal(regionToIso("jp"), "JP")
  assert.equal(regionToIso("SG-1"), "SG")
  assert.equal(regionToIso(""), "")
})

test("货币符号归一化为 ISO 代码", () => {
  assert.equal(normalizeCurrency("¥"), "CNY")
  assert.equal(normalizeCurrency("$"), "USD")
  assert.equal(normalizeCurrency("CA$"), "CAD")
  assert.equal(normalizeCurrency("€"), "EUR")
  assert.equal(normalizeCurrency("GBP"), "GBP")
  assert.equal(normalizeCurrency(""), "USD")
})

test("账单天数转换为周期名称", () => {
  assert.equal(normalizeBillingCycle(-1), "once")
  assert.equal(normalizeBillingCycle(30), "monthly")
  assert.equal(normalizeBillingCycle(90), "quarterly")
  assert.equal(normalizeBillingCycle(180), "semiannual")
  assert.equal(normalizeBillingCycle(365), "yearly")
  assert.equal(normalizeBillingCycle(730), "biennial")
  assert.equal(normalizeBillingCycle(0), "")
})

test("合并 Komari 静态节点与实时上报数据", () => {
  const uuid = "node-hfx-001"
  const nodes = mergeKomariNodes(
    [
      {
        uuid,
        name: "Halifax-Micro",
        region: "🇨🇦",
        cpu_cores: 2,
        mem_total: 2_147_483_648,
        disk_total: 55_000_000_000,
        price: 9.99,
        currency: "CA$",
        billing_cycle: 30,
        expired_at: "2027-01-01T00:00:00Z",
        traffic_limit: 1_000_000_000_000,
        traffic_limit_type: "sum",
        group: "Canada",
      },
    ],
    new Set([uuid]),
    {
      [uuid]: {
        cpu: { usage: 12.5 },
        ram: { used: 512_000_000 },
        swap: { used: 0 },
        disk: { used: 10_000_000_000 },
        load: { load1: 0.2, load5: 0.15, load15: 0.1 },
        network: { up: 1024, down: 2048, totalUp: 100_000, totalDown: 200_000 },
        connections: { tcp: 18, udp: 3 },
        uptime: 86400,
        process: 95,
        updated_at: "2026-12-07T08:00:00Z",
      },
    },
  )

  assert.equal(nodes.length, 1)
  assert.equal(nodes[0].online, true)
  assert.equal(nodes[0].country, "CA")
  assert.equal(nodes[0].currency, "CAD")
  assert.equal(nodes[0].billing_cycle, "monthly")
  assert.equal(nodes[0].metrics?.cpu, 12.5)
  assert.equal(nodes[0].metrics?.net_rx, 2048)
  assert.equal(nodes[0].metrics?.net_tx, 1024)
  assert.equal(nodes[0].month_used, 300_000)

  // 超过 50 年的永久占位到期日应归零为无到期日，避免拉爆剩余价值
  const forever = mergeKomariNodes(
    [{ uuid: "node-nas", name: "Nas", expired_at: "2226-06-01T00:00:00Z", price: 128, currency: "¥", billing_cycle: 365 }],
    new Set(),
    {},
  )
  assert.equal(forever[0].expires_at, null)
  assert.equal(forever[0].expires_in, null)
})

test("转换 Komari 历史负载与 Ping 记录", () => {
  const load = transformLoadRecords(
    [
      { time: "2026-12-07T07:00:00Z", cpu: 10, ram: 100, disk: 500, net_in: 1000, net_out: 2000, connections: 10, connections_udp: 2, process: 50 },
      { time: "2026-12-07T07:01:00Z", cpu: 20, ram: 120, disk: 500, net_in: 1500, net_out: 2500, connections: 12, connections_udp: 3, process: 55 },
    ],
    100,
  )
  assert.equal(load.metrics.length, 2)
  assert.equal(load.step, 60)
  assert.equal(load.metrics[1].cpu, 20)

  const ping = transformPingRecords(
    [
      { task_id: 1, time: "2026-12-07T07:00:00Z", value: 42 },
      { task_id: 1, time: "2026-12-07T07:01:00Z", value: -1 },
    ],
    [{ id: 1, name: "电信" }],
    1,
    60,
  )
  assert.equal(ping.probes["1"], "电信")
  assert.equal(ping.ping.length, 2)
  assert.equal(ping.ping[0].latency, 42)
  assert.equal(ping.ping[1].latency, null)
  assert.equal(ping.loss["1"], 50)
})
