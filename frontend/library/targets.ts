import { all } from '../api/paginate'
import type { CharacterSummary } from '../characters/types'
import type { Entity } from '../entities/types'

export async function fetchProjectTargets(projectId?: string): Promise<{
  characters: CharacterSummary[]
  entities: Entity[]
}> {
  const [characters, entities] = await Promise.all([
    all<CharacterSummary>('character.list', {}),
    all<Entity>('entity.list', {}),
  ])
  const belongs = (entry: { projectId?: string }) => !projectId || !entry.projectId || entry.projectId === projectId
  return {
    characters: characters.filter(belongs).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')),
    entities: entities.filter(belongs).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')),
  }
}
