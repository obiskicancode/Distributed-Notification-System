/**
 * Service instance returned by Consul service discovery.
 */
export interface Service {
  Address: string
  ServiceAddress: string
  ServicePort: number
  ServiceID: string
  ServiceName: string
  ServiceTags: string[]
}

/**
 * Error shape understood by the shared error handlers.
 */
export interface IError extends Error {
  status: false
  message: string
  status_code: number
  is_operational?: boolean
  code?: string
  validation?: any
  details?: any
  stack?: string
}
