export function createVoiceOutput(resolveUserId: (identity: string) => string | undefined) {
  const players = new Map<HTMLMediaElement, string>();
  const volumes = new Map<string, number>();
  const muted = new Set<string>();
  let output = 1;

  function apply(player: HTMLMediaElement, identity: string) {
    const userId = resolveUserId(identity);
    player.volume = output * (userId ? (volumes.get(userId) ?? 1) : 1);
    player.muted = player.volume === 0 || (userId !== undefined && muted.has(userId));
  }

  function refresh() {
    for (const [player, identity] of players) apply(player, identity);
  }

  return {
    add(player: HTMLMediaElement, identity: string) {
      players.set(player, identity);
      apply(player, identity);
    },
    remove(player: HTMLMediaElement) {
      players.delete(player);
      player.remove();
    },
    refresh,
    setOutput(volume: number) {
      output = volume;
      refresh();
    },
    setVolume(userId: string, volume: number) {
      volumes.set(userId, volume);
      refresh();
    },
    setMuted(userId: string, value: boolean) {
      if (value) muted.add(userId);
      else muted.delete(userId);
      refresh();
    },
    close() {
      for (const player of players.keys()) player.remove();
      players.clear();
    },
  };
}
