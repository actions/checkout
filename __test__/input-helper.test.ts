import {
  jest,
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll
} from '@jest/globals'
import * as path from 'path'

const originalGitHubWorkspace = process.env['GITHUB_WORKSPACE']
const gitHubWorkspace = path.resolve('/checkout-tests/workspace')

// Inputs for mock @actions/core
let inputs = {} as any

// Mutable mock github context
const mockGithubContext: any = {
  ref: 'refs/heads/some-ref',
  sha: '1234567890123456789012345678901234567890',
  repo: {owner: 'some-owner', repo: 'some-repo'},
  eventName: '',
  payload: {}
}

// Replicate @actions/core getInput behavior: it trims whitespace by default
// (String.prototype.trim(), which strips characters such as a leading U+FEFF BOM)
// unless trimWhitespace is explicitly set to false.
const getInputImpl = (name: string, options?: {trimWhitespace?: boolean}) => {
  const val = inputs[name] ?? ''
  if (options && options.trimWhitespace === false) {
    return val
  }
  return typeof val === 'string' ? val.trim() : val
}

// Mock @actions/core before loading input-helper
jest.unstable_mockModule('@actions/core', () => ({
  getInput: jest.fn(getInputImpl),
  getBooleanInput: jest.fn((name: string) => inputs[name]),
  getMultilineInput: jest.fn((name: string) =>
    inputs[name] ? String(inputs[name]).split('\n').filter(Boolean) : []
  ),
  error: jest.fn(),
  warning: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
  setFailed: jest.fn(),
  setOutput: jest.fn(),
  setSecret: jest.fn()
}))

// Mock @actions/github before loading input-helper
const mockCompareCommits = jest.fn<() => Promise<unknown>>()
jest.unstable_mockModule('@actions/github', () => ({
  context: mockGithubContext,
  getOctokit: jest.fn(() => ({
    rest: {repos: {compareCommitsWithBasehead: mockCompareCommits}}
  }))
}))

// Mock fs-helper
const mockDirectoryExistsSync = jest.fn((p: string) => p === gitHubWorkspace)
jest.unstable_mockModule('../src/fs-helper.js', () => ({
  directoryExistsSync: mockDirectoryExistsSync,
  fileExistsSync: jest.fn()
}))

// Mock workflow-context-helper
const mockGetOrganizationId = jest.fn(async () => 123456)
jest.unstable_mockModule('../src/workflow-context-helper.js', () => ({
  getOrganizationId: mockGetOrganizationId
}))

// Dynamic imports after mocking
const core = await import('@actions/core')
const github = await import('@actions/github')
const inputHelper = await import('../src/input-helper.js')
type IGitSourceSettings =
  import('../src/git-source-settings.js').IGitSourceSettings

describe('input-helper tests', () => {
  beforeAll(() => {
    // GitHub workspace
    process.env['GITHUB_WORKSPACE'] = gitHubWorkspace
  })

  beforeEach(() => {
    // Reset inputs
    inputs = {}
    jest.clearAllMocks()
    // Re-apply default mocks
    ;(core.getInput as jest.Mock<any>).mockImplementation(getInputImpl as any)
    mockDirectoryExistsSync.mockImplementation(
      (p: string) => p === gitHubWorkspace
    )
    mockGetOrganizationId.mockResolvedValue(123456)
  })

  afterAll(() => {
    // Restore GitHub workspace
    delete process.env['GITHUB_WORKSPACE']
    if (originalGitHubWorkspace) {
      process.env['GITHUB_WORKSPACE'] = originalGitHubWorkspace
    }

    // Restore @actions/github context
    mockGithubContext.ref = 'refs/heads/some-ref'
    mockGithubContext.sha = '1234567890123456789012345678901234567890'
  })

  it('sets defaults', async () => {
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings).toBeTruthy()
    expect(settings.authToken).toBeFalsy()
    expect(settings.clean).toBe(true)
    expect(settings.commit).toBeTruthy()
    expect(settings.commit).toBe('1234567890123456789012345678901234567890')
    expect(settings.filter).toBe(undefined)
    expect(settings.sparseCheckout).toBe(undefined)
    expect(settings.sparseCheckoutConeMode).toBe(true)
    expect(settings.fetchDepth).toBe(1)
    expect(settings.fetchTags).toBe(false)
    expect(settings.showProgress).toBe(true)
    expect(settings.lfs).toBe(false)
    expect(settings.ref).toBe('refs/heads/some-ref')
    expect(settings.repositoryName).toBe('some-repo')
    expect(settings.repositoryOwner).toBe('some-owner')
    expect(settings.repositoryPath).toBe(gitHubWorkspace)
    expect(settings.setSafeDirectory).toBe(true)
    expect(settings.allowUnsafePrCheckout).toBe(false)
  })

  it('qualifies ref', async () => {
    let originalRef = mockGithubContext.ref
    try {
      mockGithubContext.ref = 'some-unqualified-ref'
      const settings: IGitSourceSettings = await inputHelper.getInputs()
      expect(settings).toBeTruthy()
      expect(settings.commit).toBe('1234567890123456789012345678901234567890')
      expect(settings.ref).toBe('refs/heads/some-unqualified-ref')
    } finally {
      mockGithubContext.ref = originalRef
    }
  })

  it('requires qualified repo', async () => {
    inputs.repository = 'some-unqualified-repo'
    try {
      await inputHelper.getInputs()
      throw 'should not reach here'
    } catch (err) {
      expect(`(${(err as any).message}`).toMatch(
        "Invalid repository 'some-unqualified-repo'"
      )
    }
  })

  it('roots path', async () => {
    inputs.path = 'some-directory/some-subdirectory'
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.repositoryPath).toBe(
      path.join(gitHubWorkspace, 'some-directory', 'some-subdirectory')
    )
  })

  it('sets ref to empty when explicit sha', async () => {
    inputs.ref = '1111111111222222222233333333334444444444'
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.ref).toBeFalsy()
    expect(settings.commit).toBe('1111111111222222222233333333334444444444')
  })

  it('sets ref to empty when explicit sha-256', async () => {
    inputs.ref =
      '1111111111222222222233333333334444444444555555555566666666667777'
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.ref).toBeFalsy()
    expect(settings.commit).toBe(
      '1111111111222222222233333333334444444444555555555566666666667777'
    )
  })

  it('sets sha to empty when explicit ref', async () => {
    inputs.ref = 'refs/heads/some-other-ref'
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.ref).toBe('refs/heads/some-other-ref')
    expect(settings.commit).toBeFalsy()
  })

  it('does not reclassify a ref as sha when a BOM is prefixed', async () => {
    // A fork branch named "<U+FEFF>" + 40 hex chars. core.getInput trims the
    // BOM by default, which previously collapsed this into a bare SHA and
    // bypassed the unsafe fork PR checkout guard.
    inputs.ref = '\uFEFF522d932fae5296da51fdf431934425ecf891c6a2'
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.commit).toBeFalsy()
    expect(settings.ref).toBe('522d932fae5296da51fdf431934425ecf891c6a2')
  })

  it('does not reclassify a sha-256 ref as sha when a BOM is prefixed', async () => {
    inputs.ref =
      '\uFEFF1111111111222222222233333333334444444444555555555566666666667777'
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.commit).toBeFalsy()
    expect(settings.ref).toBe(
      '1111111111222222222233333333334444444444555555555566666666667777'
    )
  })

  it('treats a sha surrounded by ascii whitespace as a commit', async () => {
    // ASCII whitespace can only come from the workflow author's YAML (git ref
    // names cannot contain it), so trimming it and treating the value as a
    // commit is safe.
    inputs.ref = '  1111111111222222222233333333334444444444  '
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.ref).toBeFalsy()
    expect(settings.commit).toBe('1111111111222222222233333333334444444444')
  })

  it('sets workflow organization ID', async () => {
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.workflowOrganizationId).toBe(123456)
  })

  describe('unsafe PR checkout guard', () => {
    const forkPayload = {
      repository: {id: 100},
      pull_request: {
        head: {
          sha: '1234567890123456789012345678901234567890',
          repo: {id: 200, full_name: 'attacker/fork'}
        },
        merge_commit_sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
      }
    }

    it('allows the default self-checkout on a fork pull_request_target', async () => {
      const originalEvent = mockGithubContext.eventName
      const originalPayload = mockGithubContext.payload
      try {
        mockGithubContext.eventName = 'pull_request_target'
        mockGithubContext.payload = forkPayload
        // Simulate a rebase/fast-forward merge where the base tip (event SHA)
        // equals the PR head SHA. The default self-checkout must still succeed.
        mockGithubContext.sha = '1234567890123456789012345678901234567890'
        const settings: IGitSourceSettings = await inputHelper.getInputs()
        expect(settings.commit).toBe('1234567890123456789012345678901234567890')
      } finally {
        mockGithubContext.eventName = originalEvent
        mockGithubContext.payload = originalPayload
      }
    })

    it('refuses an explicit fork repository on pull_request_target', async () => {
      const originalEvent = mockGithubContext.eventName
      const originalPayload = mockGithubContext.payload
      try {
        mockGithubContext.eventName = 'pull_request_target'
        mockGithubContext.payload = forkPayload
        inputs.repository = 'attacker/fork'
        await expect(inputHelper.getInputs()).rejects.toThrow(
          /Refusing to check out fork pull request code/
        )
      } finally {
        mockGithubContext.eventName = originalEvent
        mockGithubContext.payload = originalPayload
      }
    })
  })

  describe('explicit checkout pins on a fork PR workflow_run', () => {
    const originalServerUrl = process.env['GITHUB_SERVER_URL']
    const originalApiUrl = process.env['GITHUB_API_URL']
    const workflowSha = '1234567890123456789012345678901234567890'
    const ancestorSha = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    const mergeSha = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'

    beforeEach(() => {
      process.env['GITHUB_SERVER_URL'] = 'https://github.com'
      process.env['GITHUB_API_URL'] = 'https://api.github.com'
      inputs.token = 'checkout-token'
      mockGithubContext.eventName = 'workflow_run'
      mockGithubContext.payload = {
        repository: {id: 100},
        workflow_run: {
          event: 'pull_request',
          head_repository: {id: 200, full_name: 'fork-owner/some-repo'},
          head_sha: 'cccccccccccccccccccccccccccccccccccccccc'
        }
      }
      mockCompareCommits.mockReset()
      mockCompareCommits.mockRejectedValue(new Error('API unavailable'))
    })

    afterEach(() => {
      mockGithubContext.eventName = ''
      mockGithubContext.payload = {}
      if (originalServerUrl === undefined) {
        delete process.env['GITHUB_SERVER_URL']
      } else {
        process.env['GITHUB_SERVER_URL'] = originalServerUrl
      }
      if (originalApiUrl === undefined) {
        delete process.env['GITHUB_API_URL']
      } else {
        process.env['GITHUB_API_URL'] = originalApiUrl
      }
    })

    it.each([
      'https://other.example.com',
      'http://github.com',
      'https://github.com:8443'
    ])(
      'skips workflow history on another server origin: %s',
      async serverUrl => {
        inputs.ref = mergeSha
        inputs['github-server-url'] = serverUrl

        await expect(inputHelper.getInputs()).resolves.toMatchObject({
          commit: mergeSha
        })
        expect(github.getOctokit).not.toHaveBeenCalled()
        expect(mockCompareCommits).not.toHaveBeenCalled()
      }
    )

    it.each([
      [
        'https://github.example.com',
        'https://GITHUB.EXAMPLE.COM:443/',
        'https://github.example.com/api/v3'
      ],
      ['https://org.ghe.com', 'https://org.ghe.com/', 'https://api.org.ghe.com']
    ])(
      'uses the workflow API URL for workflow history on %s',
      async (workflowServer, checkoutServer, apiUrl) => {
        process.env['GITHUB_SERVER_URL'] = workflowServer
        process.env['GITHUB_API_URL'] = apiUrl
        inputs['github-server-url'] = checkoutServer
        inputs.ref = ancestorSha
        mockCompareCommits.mockResolvedValue({
          data: {
            base_commit: {sha: workflowSha},
            merge_base_commit: {sha: ancestorSha}
          }
        })

        await expect(inputHelper.getInputs()).resolves.toMatchObject({
          commit: ancestorSha
        })
        expect(github.getOctokit).toHaveBeenCalledWith('checkout-token', {
          baseUrl: apiUrl
        })
        expect(mockCompareCommits).toHaveBeenCalledTimes(1)
      }
    )

    it('verifies an SSH pin whose host matches the workflow server', async () => {
      inputs['ssh-key'] = 'some ssh private key'
      inputs['github-server-url'] = 'https://github.com:8443'
      inputs.ref = mergeSha
      mockCompareCommits.mockResolvedValue({
        data: {
          base_commit: {sha: workflowSha},
          merge_base_commit: {sha: ancestorSha}
        }
      })

      await expect(inputHelper.getInputs()).rejects.toThrow(
        /Refusing to check out the requested commit/
      )
      expect(github.getOctokit).toHaveBeenCalledWith('checkout-token', {
        baseUrl: 'https://api.github.com'
      })
    })

    it('verifies a pin on the workflow repository with a .git suffix', async () => {
      inputs.repository = 'some-owner/some-repo.git'
      inputs.ref = mergeSha
      mockCompareCommits.mockResolvedValue({
        data: {
          base_commit: {sha: workflowSha},
          merge_base_commit: {sha: ancestorSha}
        }
      })

      await expect(inputHelper.getInputs()).rejects.toThrow(
        /Refusing to check out the requested commit/
      )
      expect(mockCompareCommits).toHaveBeenCalledWith(
        expect.objectContaining({owner: 'some-owner', repo: 'some-repo'})
      )
    })

    it.each([
      ['a PR merge commit outside workflow history', workflowSha, ancestorSha],
      ['a comparison against an unexpected base', ancestorSha, mergeSha]
    ])('refuses %s without PR metadata', async (_, base, mergeBase) => {
      inputs.ref = mergeSha
      mockCompareCommits.mockResolvedValue({
        data: {
          base_commit: {sha: base},
          merge_base_commit: {sha: mergeBase}
        }
      })

      await expect(inputHelper.getInputs()).rejects.toThrow(
        /Refusing to check out the requested commit/
      )
    })

    it('allows a pin verified to be in workflow history', async () => {
      inputs.ref = ancestorSha.toUpperCase()
      mockCompareCommits.mockResolvedValue({
        data: {
          base_commit: {sha: workflowSha},
          merge_base_commit: {sha: ancestorSha}
        }
      })

      await expect(inputHelper.getInputs()).resolves.toMatchObject({
        ref: '',
        commit: inputs.ref
      })
    })

    it('refuses a pin if the comparison is unavailable', async () => {
      inputs.ref = mergeSha

      await expect(inputHelper.getInputs()).rejects.toThrow(
        /Unable to verify the requested commit/
      )
    })

    it('allows a pin when the workflow explicitly opts out', async () => {
      inputs.ref = mergeSha
      inputs['allow-unsafe-pr-checkout'] = 'true'

      await expect(inputHelper.getInputs()).resolves.toMatchObject({
        ref: '',
        commit: mergeSha
      })
      expect(mockCompareCommits).not.toHaveBeenCalled()
    })

    it.each([
      ['default checkout', '', 'refs/heads/some-ref', workflowSha],
      ['named branch', 'refs/heads/main', 'refs/heads/main', undefined],
      ['workflow commit', workflowSha, '', workflowSha]
    ])('allows %s without a comparison', async (_, inputRef, ref, commit) => {
      inputs.ref = inputRef

      const settings = await inputHelper.getInputs()
      expect(settings.ref).toBe(ref)
      expect(settings.commit).toBe(commit)
      expect(mockCompareCommits).not.toHaveBeenCalled()
    })
  })
})
