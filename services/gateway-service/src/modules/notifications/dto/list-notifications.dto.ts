import { IsIn, ValidateIf } from "class-validator"
import { ApiPropertyOptional } from "@nestjs/swagger"
import { PaginationDto } from "../../../common/dto/pagination.dto"

/**
 * Notification list filters in addition to pagination.
 */
export class NotificationListDto extends PaginationDto {
  @ApiPropertyOptional({
    enum: ["queued", "processing", "sent", "partially_sent", "failed"],
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(["queued", "processing", "sent", "partially_sent", "failed"])
  status?: string
  @ApiPropertyOptional({ enum: ["email", "push"] })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(["email", "push"])
  notification_type?: string
}
