const commands = ['ready', 'back', 'close', 'activity'] as const;
type Command = typeof commands[number];

export function tourUrl(version: string) {
  if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) throw new Error('Invalid tour version');
  return `https://api.relithy.space/windows-tours/${version}.html`;
}

export function tourCommand(message: unknown, version: string): Command | null {
  if (!message || typeof message !== 'object' || !('tour' in message) || message.tour !== version || !('type' in message)) return null;
  return commands.find(command => command === message.type) ?? null;
}

export function activityUrl(url: unknown): url is string {
  return typeof url === 'string' && /^https:\/\/github\.com\/Mirikawww\/Irio-for-Windows\/(?:commit\/[a-f0-9]{40}|compare\/[a-f0-9]{40}\.\.\.[a-f0-9]{40}|(?:issues|pull)\/\d+)$/.test(url);
}