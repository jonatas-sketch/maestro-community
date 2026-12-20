/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
export const permissions = ["tasks", "manage", "bots", "support", "whatsapp", "readGroups", "postGroups"] as const;
export type Permission = typeof permissions[number];
export type Member = { id: string; name: string; owner: boolean };
export type Team = {
  me: Member;
  people: Member[];
  rights: Permission[];
  bots: { id: string; name: string; title?: string; section?: string }[];
  groups: { id: string; name: string }[];
};
