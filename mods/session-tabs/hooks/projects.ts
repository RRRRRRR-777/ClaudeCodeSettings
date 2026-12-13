import type { SessionSection } from '../types'

export type Project = { id: string; name: string }

export type PanelCommand =
  | { kind: 'open' }
  | { kind: 'add'; project: Project }
  | { kind: 'remove'; name: string }
  | { kind: 'invalid' }

/** ブラウザのURLとアプリのリンクのどちらからも、Project の id を取り出す。 */
const PROJECT_LINK =
  /^(?:https|claude):\/\/claude\.ai\/(?:code|epitaxy)\/project\/(chan_\w{6,120})\/?(?:[?#].*)?$/
const PROJECT_ID = /^chan_\w{6,120}$/

export const parseCommand = (args: string): PanelCommand => {
  const [action = '', ...rest] = args.trim().split(/\s+/)

  if (action === '') {
    return { kind: 'open' }
  }

  if (action === 'add') {
    const [link = '', ...words] = rest
    const id = PROJECT_LINK.exec(link)?.[1]
    const name = words.join(' ')

    return id === undefined || name === ''
      ? { kind: 'invalid' }
      : { kind: 'add', project: { id, name } }
  }

  const name = rest.join(' ')

  return action === 'remove' && name !== ''
    ? { kind: 'remove', name }
    : { kind: 'invalid' }
}

const isProject = (value: unknown): value is Project => {
  const project = value as Partial<Project> | null

  return (
    typeof project?.id === 'string' &&
    PROJECT_ID.test(project.id) &&
    typeof project.name === 'string'
  )
}

/** 保存された値を読む。形が違うものは捨てる。 */
export const toProjects = (stored: unknown): Project[] =>
  Array.isArray(stored) ? stored.filter(isProject) : []

/** 同じ Project を登録し直したら、位置を変えずに名前だけを変える。 */
export const addProject = (projects: readonly Project[], added: Project) =>
  projects.some(({ id }) => id === added.id)
    ? projects.map(project => (project.id === added.id ? added : project))
    : [...projects, added]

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
          })),
        },
      ]
