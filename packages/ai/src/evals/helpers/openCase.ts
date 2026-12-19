import type { TestContext } from 'vitest'

/**
 * Wraps an eval case as an open case: an input the prompt is known to get wrong, tracked by an issue. The case runs and
 * its output is logged like any other, but a miss does not fail the run. When it passes, it is logged and, on GitHub
 * Actions, reported as a notice on the run, so that it can be promoted to a normal case.
 *
 * A miss is let through only on the last attempt the case is allowed. Earlier attempts throw, so the eval project's
 * retry runs them again: an open case is reported as passing exactly when it would have passed as a normal case.
 */
const openCase =
  (issue: number, fn: (context: TestContext) => Promise<void>) =>
  async (context: TestContext): Promise<void> => {
    const url = `https://github.com/cybersemics/em/issues/${issue}`
    try {
      await fn(context)
    } catch (error) {
      const { retry } = context.task
      const retries = typeof retry === 'number' ? retry : (retry?.count ?? 0)
      if ((context.task.result?.retryCount ?? 0) < retries) throw error
      console.info(`Open case still fails (${url}): ${context.task.name}\n${(error as Error).message}`)
      return
    }
    const promotion = `${context.task.name}. Promote it to a normal case, and update ${url}.`
    console.info(`Open case passes: ${promotion}`)
    // A workflow command rather than context.annotate: Vitest locates an annotation by the test file's frame on the
    // synchronous stack, which is gone once this helper has awaited the case, and the GitHub Actions reporter drops an
    // annotation without a location. Written to stdout directly, since Vitest prefixes console output with styling
    // that keeps GitHub from recognizing the command.
    if (process.env.GITHUB_ACTIONS === 'true') {
      process.stdout.write(`::notice title=Open case passes::${promotion}\n`)
    }
  }

export default openCase
