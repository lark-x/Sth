import { ref } from 'vue'

type SearchContext = { query: string } & (
  | { questionId?: string; noteId?: never }
  | { questionId?: never; noteId?: string }
)

export const searchContext = ref<SearchContext>({ query: '' })

export function startSearch(context: SearchContext) {
  searchContext.value = { ...context }
}

export function clearSearchContext() {
  startSearch({ query: '' })
}
