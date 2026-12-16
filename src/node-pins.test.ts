import { readFileSync } from "fs"
import path from "path"
import { describe, expect, it } from "vitest"

/** The exact Node version a root config file pins, e.g. `node = "26.15.0"` */
function pinnedNode(file: string): string | undefined {
  const contents = readFileSync(path.resolve(__dirname, "..", file), "utf8")
  return contents.match(/^node = "(\d+\.\d+\.\d+)"$/m)?.[1]
}

describe("Node version pins", () => {
  // CI only reads mise.toml, so nothing else would notice proto users getting
  // a different Node
  it("pins the same exact version in .prototools as in mise.toml", () => {
    const misePin = pinnedNode("mise.toml")

    expect(misePin).toBeDefined()
    expect(pinnedNode(".prototools")).toBe(misePin)
  })
})
