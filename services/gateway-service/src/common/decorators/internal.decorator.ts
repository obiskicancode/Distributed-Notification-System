import { SetMetadata } from "@nestjs/common"

export const IS_INTERNAL_KEY = "isInternal"

export const AllowInternal = () => SetMetadata(IS_INTERNAL_KEY, true)

export const INTERNAL_ONLY_KEY = "internalOnly"

export const InternalOnly = () => SetMetadata(INTERNAL_ONLY_KEY, true)
