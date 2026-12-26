// Stand-in for tasks 19 and 20 of foundation-auth, only to type-check the examples
import type { Role } from '@/generated/prisma/enums'
export declare function requireAuth(): Promise<{ user: { id: string; role: Role } }>
