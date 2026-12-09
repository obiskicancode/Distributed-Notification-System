import { IsIn, IsInt, Min, Max, ValidateIf } from "class-validator"
import { ApiPropertyOptional } from "@nestjs/swagger"
import type { KeyRole } from "@dns/contracts"

/**
 * Payload for issuing an application key.
 */
export class RotateKeyDto {
  @ApiPropertyOptional({ default: 30, minimum: 1, maximum: 90 })
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(90)
  expires_in_days?: number
}
export class IssueKeyDto extends RotateKeyDto {
  @ApiPropertyOptional({
    enum: ["management", "delivery"],
    default: "delivery",
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(["management", "delivery"])
  role?: KeyRole
}
