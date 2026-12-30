// Public schema from: supabase gen types typescript --schema public
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  public: {
    Tables: Record<never, never>
    Views: Record<never, never>
    Functions: {
      award_step: { Args: { p_request: Json }; Returns: Json }
      casino_step: { Args: { p_request: Json }; Returns: Json }
      confirm_result: { Args: { p_request: Json }; Returns: Json }
      duel_step: { Args: { p_request: Json }; Returns: Json }
      edit_profile: { Args: { p_request: Json }; Returns: Json }
      get_history: { Args: { p_player_id: string; p_tournament_id: string }; Returns: Json }
      get_state: { Args: { p_tournament_id: string }; Returns: Json }
      get_tv: { Args: { p_tournament_id: string; p_tv_invite: string }; Returns: Json }
      join_tournament: { Args: { p_request: Json }; Returns: Json }
      manage_player: { Args: { p_request: Json }; Returns: Json }
      recover_access: { Args: { p_request: Json }; Returns: Json }
      score_team: { Args: { p_request: Json }; Returns: Json }
      submit_count: { Args: { p_request: Json }; Returns: Json }
      submit_timer: { Args: { p_request: Json }; Returns: Json }
      tournament_step: { Args: { p_request: Json }; Returns: Json }
      write_bet: { Args: { p_request: Json }; Returns: Json }
    }
    Enums: Record<never, never>
    CompositeTypes: Record<never, never>
  }
}
