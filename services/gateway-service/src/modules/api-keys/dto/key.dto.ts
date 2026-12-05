import { IsIn, ValidateIf } from "class-validator"
import { ApiPropertyOptional } from "@nestjs/swagger"
import type { KeyRole } from "@dns/contracts"

/**
 * Payload for issuing an application key.
 */
export class IssueKeyDto {
  @ApiPropertyOptional({
    enum: ["management", "delivery"],
    default: "delivery",
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(["management", "delivery"])
  role?: KeyRole
}
