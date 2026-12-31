import type ThoughtId from '../../@types/ThoughtId'
import { ABSOLUTE_TOKEN, EM_TOKEN, GLOBAL_ROOT_TOKEN, HOME_TOKEN } from '../../constants'

const SYSTEM_ROOT_THOUGHT_IDS = [HOME_TOKEN, EM_TOKEN, ABSOLUTE_TOKEN] as const

// Lexeme indexing excludes the global root as well as the system roots created under it.
const ROOT_THOUGHT_IDS: ReadonlySet<ThoughtId> = new Set([GLOBAL_ROOT_TOKEN, ...SYSTEM_ROOT_THOUGHT_IDS])

export default { SYSTEM_ROOT_THOUGHT_IDS, ROOT_THOUGHT_IDS }
