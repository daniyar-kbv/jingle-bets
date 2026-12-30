import type { Ack, Failure, HistoryItem, MyView, Reply, TVView, Writes } from '../contracts'

export type Connection = 'ready' | 'interrupted'
export type Watch = (refresh: () => void, connection: (state: Connection) => void) => () => void

export interface PlayerApi {
  state(): Promise<MyView>
  history(playerId: string): Promise<HistoryItem[]>
  join(request: Writes['join_tournament']): Promise<Reply<Ack>>
  edit(request: Writes['edit_profile']): Promise<Reply<Ack>>
  manage(request: Writes['manage_player']): Promise<Reply<Ack>>
  step(request: Writes['tournament_step']): Promise<Reply<Ack>>
  score(request: Writes['score_team']): Promise<Reply<Ack>>
  confirm(request: Writes['confirm_result']): Promise<Reply<Ack>>
  watch: Watch
  watchAvatars(refresh: () => void): () => void
}

export interface TvApi {
  state(): Promise<TVView>
  watch: Watch
}

export class RejectedRead extends Error {
  constructor(readonly code: Failure) {
    super(code)
  }
}
