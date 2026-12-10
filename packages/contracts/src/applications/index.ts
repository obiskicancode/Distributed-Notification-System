export type KeyRole = "management" | "delivery"

export interface Application {
  id: string
  name: string
  rate_limit: number
  key_id?: string
  key_role?: KeyRole
}
