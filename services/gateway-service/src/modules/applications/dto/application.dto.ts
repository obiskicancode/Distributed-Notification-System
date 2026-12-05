import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator"
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger"

/**
 * Payload for registering a new application.
 */
export class RegisterApplicationDto {
  @ApiProperty({ example: "Orders application", maxLength: 150 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string
  @ApiPropertyOptional({
    type: "integer",
    minimum: 1,
    maximum: 100000,
    default: 100,
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(100000)
  rate_limit?: number
}

/**
 * Fields an application may update on itself.
 */
export class UpdateApplicationDto {
  @ApiPropertyOptional({ maxLength: 150 })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name?: string
}

/**
 * Fields an operator may update on any application.
 */
export class OperatorUpdateApplicationDto extends UpdateApplicationDto {
  @ApiPropertyOptional()
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  enabled?: boolean
  @ApiPropertyOptional({ type: "integer", minimum: 1, maximum: 100000 })
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(100000)
  rate_limit?: number
}
