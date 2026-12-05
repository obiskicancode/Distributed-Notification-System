/**
 * Permission level attached to an application API key.
 */
export type KeyRole = "management" | "delivery"

/**
 * An authenticated application that submits notifications.
 */
export interface Application {
  id: string
  name: string
  rate_limit: number
  key_id?: string
  key_role?: KeyRole
}
