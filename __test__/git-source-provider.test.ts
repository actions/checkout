import {describe, it, expect} from '@jest/globals'
import {parseCommitSHA} from '../src/git-source-provider.js'

const sha1 = 'f548e57e544e1ff5a4c46bf1e1b8685f8e4a348a'
const sha256 =
  '1234567890123456789012345678901234567890123456789012345678901234'

describe('parseCommitSHA', () => {
  it('parses the SHA from default git log -1 output', () => {
    expect(
      parseCommitSHA(
        `commit ${sha1}\nAuthor: A U Thor <a@example.com>\n\n    subject\n`
      )
    ).toBe(sha1)
  })

  it('parses a SHA-256 commit header', () => {
    expect(parseCommitSHA(`commit ${sha256}\nAuthor: A U Thor\n`)).toBe(sha256)
  })

  it('parses a decorated commit header', () => {
    expect(parseCommitSHA(`commit ${sha1} (HEAD -> main)\n`)).toBe(sha1)
  })

  it('returns undefined for an abbreviated SHA', () => {
    expect(parseCommitSHA('commit f548e57\nAuthor: A U Thor\n')).toBe(undefined)
  })

  it('returns undefined for a custom log format', () => {
    expect(parseCommitSHA(`${sha1} subject\n`)).toBe(undefined)
    expect(parseCommitSHA('')).toBe(undefined)
  })

  it('does not parse a commit line in the message body', () => {
    expect(parseCommitSHA(`subject\n\ncommit ${sha1}\n`)).toBe(undefined)
  })
})
