export const githubConnectionMessages = {
  registered: 'GitHub App создано. Установите его на нужные репозитории и подключите аккаунт.',
  'setup-failed': 'Не удалось настроить GitHub App. Попробуйте ещё раз.',
  cancelled: 'Подключение GitHub отменено.',
  failed: 'Не удалось подключить GitHub. Попробуйте ещё раз.',
  unconfigured: 'Подключение GitHub недоступно по этому адресу панели.',
}

export type GitHubConnectionMessage = keyof typeof githubConnectionMessages

export const githubAccessMessages = {
  reconnect: 'Доступ к GitHub истёк. Подключите аккаунт заново.',
  unavailable: 'Не удалось обновить доступ к GitHub. DevCheck попробует снова при следующем обращении.',
}

export function isGitHubConnectionMessage(value: unknown): value is GitHubConnectionMessage {
  return typeof value === 'string' && Object.hasOwn(githubConnectionMessages, value)
}
