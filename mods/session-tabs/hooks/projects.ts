import type { Project, SessionSection } from '../types'

const PROJECT_ID = /^chan_[\w-]{1,120}$/
const UNTITLED = 'Untitled project'

type ListedProject = { id: string; name?: string | null }

const isOpenProject = (value: unknown): value is ListedProject => {
  const project = value as { id?: unknown; archived_at?: unknown } | null

  return (
    typeof project?.id === 'string' &&
    PROJECT_ID.test(project.id) &&
    (project.archived_at ?? null) === null
  )
}

/** Project の一覧(JSON文字列)を読む。アーカイブしたものは除く。 */
export const toProjects = (listJson: string): Project[] => {
  const body = JSON.parse(listJson) as { data?: unknown } | null

  if (!Array.isArray(body?.data)) {
    throw new Error('Project の一覧の形式が想定と違う')
  }

  return body.data
    .filter(isOpenProject)
    .map(({ id, name }) => ({ id, name: name || UNTITLED }))
}

/** Project の中のチャットは並べない。 */
export const projectSections = (
  projects: readonly Project[],
): SessionSection[] =>
  projects.length === 0
    ? []
    : [
        {
          title: 'Projects',
          tabs: projects.map(({ id, name }) => ({
            id,
            title: name,
            state: 'project',
            link: `claude://claude.ai/epitaxy/project/${id}`,
            menu: [],
            menuNote: null,
          })),
        },
      ]
