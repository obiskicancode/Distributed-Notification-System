import { applyDecorators, SetMetadata } from "@nestjs/common"
import { ApiResponse, ApiSecurity } from "@nestjs/swagger"
export const PROVISIONING_ONLY = "provisioningOnly"
export const MANAGEMENT_ONLY = "managementOnly"

/**
 * Restricts an operator route to a valid provisioning token.
 */
export const ProvisioningOnly = () =>
  applyDecorators(
    SetMetadata(PROVISIONING_ONLY, true),
    ApiSecurity("provisioning-token"),
    ApiResponse({
      status: 401,
      description: "Valid X-Provisioning-Token required",
    }),
  )
/**
 * Restricts an application route to a management-role API key.
 */
export const ManagementOnly = () =>
  applyDecorators(
    SetMetadata(MANAGEMENT_ONLY, true),
    ApiSecurity("application-key"),
    ApiResponse({
      status: 401,
      description: "Valid application API key required",
    }),
    ApiResponse({
      status: 403,
      description: "An application management key is required",
    }),
  )

export const MANAGEMENT_WRITES = "managementWrites"

/**
 * Requires a management key for non-read methods on an application route.
 */
export const ManagementWrites = () => SetMetadata(MANAGEMENT_WRITES, true)
