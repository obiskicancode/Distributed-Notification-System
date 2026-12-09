import { applyDecorators, SetMetadata } from "@nestjs/common"
import { ApiHeader, ApiResponse, ApiSecurity } from "@nestjs/swagger"
export const OPERATOR_ONLY = "operatorOnly"
export const MANAGEMENT_ONLY = "managementOnly"

/**
 * Restricts an operator route to a signed operator request.
 */
export const OperatorOnly = () =>
  applyDecorators(
    SetMetadata(OPERATOR_ONLY, true),
    ApiSecurity("operator-signature"),
    ApiHeader({
      name: "X-Operator-Timestamp",
      required: true,
      description: "Unix seconds within 60 seconds of the gateway clock",
    }),
    ApiHeader({
      name: "X-Operator-Nonce",
      required: true,
      description: "Fresh UUID for each signed request",
    }),
    ApiResponse({
      status: 401,
      description: "Valid signed operator request required",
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

export const ACTIVATION_ONLY = "activationOnly"
export const ActivationOnly = () => SetMetadata(ACTIVATION_ONLY, true)
