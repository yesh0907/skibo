// Keep handles distinct from seven-character legacy codes at the API boundary.
export function invitePath(invite: string) {
  return invite.startsWith("@") ? "/game/" + invite.slice(1) : "/" + invite;
}
