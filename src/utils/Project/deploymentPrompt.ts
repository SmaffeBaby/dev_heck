import type { Environment, Project } from '../../types/shared/inventory'

export interface DeploymentSsh {
  host: string
  port: number
  user: string
  fingerprint?: string
}

export interface DeploymentTarget {
  host: string
  port: string
  user: string
  directory: string
  url: string
  localSource?: string
}

export type DeploymentAccess = Partial<Record<Environment, DeploymentSsh>>

export function parseDeploymentSsh(host: string, port: string, user: string): DeploymentSsh | null {
  const hostname = host.trim()
  const username = user.trim()
  const portNumber = Number(port)
  let validHost = /^[a-z0-9][a-z0-9._-]{0,252}$/i.test(hostname)
  if (/^[0-9a-f:.]+$/i.test(hostname) && hostname.includes(':')) {
    try {
      validHost = !!new URL(`http://[${hostname}]`).hostname
    } catch {
      validHost = false
    }
  }
  if (!validHost || !/^[a-z0-9_][a-z0-9_.-]*\$?$/i.test(username)
      || !/^\d{1,5}$/.test(port) || portNumber < 1 || portNumber > 65535) return null
  return { host: hostname, user: username, port: portNumber }
}

function sshCommand({ host, user, port }: DeploymentSsh) {
  return `ssh -p ${port} -- '${user}@${host}'`
}

export function buildDeploymentPrompt(project: Project, environment: Environment, access: DeploymentAccess, target: DeploymentTarget) {
  const source = access[environment]
  const localSource = target.localSource?.trim()
  const production = parseDeploymentSsh(target.host, target.port, target.user)
  const otherNetwork = environment === 'dev' ? access.crm : access.dev
  const otherLabel = environment === 'dev' ? 'CRM' : 'Dev'

  return [
    `Помоги развернуть проект ${project.name} в продакшене. Используй мои подтверждённые параметры и возможности подключения в этой сессии.`,
    '',
    'Проект и источник',
    localSource
      ? `- Используй локальный источник, который я указал: ${localSource}. Это каталог или архив с проектом.`
      : '- Если я указал или приложил локальный каталог либо архив с проектом, используй его как источник релиза. Иначе используй источник из карточки проекта.',
    `- Окружение источника: ${environment === 'dev' ? 'Dev-projects' : 'CRM'}.`,
    `- Каталог из карточки проекта: ${project.path}.`,
    ...(source ? [
      `- SSH к источнику: \`${sshCommand(source)}\`.`,
      ...(source.fingerprint ? [`- Отпечаток ключа источника (ED25519): ${source.fingerprint}.`] : []),
    ] : ['- SSH к источнику: уточни у меня или используй доступный локальный репозиторий.']),
    ...(project.stack.length ? [`- Обнаруженный стек: ${project.stack.join(', ')}.`] : []),
    ...(project.components.length ? [`- Компоненты: ${project.components.map(component => component.path).join(', ')}.`] : []),
    ...(project.publishedUrl ? [`- Адрес текущей публикации: ${project.publishedUrl}.`] : []),
    ...(otherNetwork ? [`- ${otherLabel}, если нужен доступ к внутренней инфраструктуре: \`${sshCommand(otherNetwork)}\`${otherNetwork.fingerprint ? ` (ED25519 ${otherNetwork.fingerprint})` : ''}.`] : []),
    '',
    'Продакшен',
    production
      ? `- SSH: \`${sshCommand(production)}\`.`
      : '- SSH: уточни у меня адрес, пользователя и порт целевого сервера. Не используй Dev или CRM как целевой сервер без подтверждения.',
    `- Каталог развёртывания: ${target.directory.trim() || 'определи по действующей публикации проекта на целевом сервере или уточни у меня'}.`,
    `- Адрес сайта: ${target.url.trim() || 'уточни у меня, если он ещё не настроен'}.`,
    '- Доступ используй через настроенный SSH-ключ, SSH-агент или интерактивный вход в терминале. Проверь отпечаток ключа сервера при первом подключении. Пароли, содержимое приватных ключей и секретные переменные передаются только через защищённые средства окружения.',
    '',
    'Замена стартовой страницы локальным проектом',
    '- Если по адресу проекта сейчас открывается стартовая страница DevCheck, разверни локальный проект в указанном каталоге продакшена, где лежит эта заглушка `index.html`. Размести в этом каталоге файлы релиза и конфигурацию рабочего стека. Для Docker Compose запускай сервисы с рабочим каталогом внутри каталога проекта и проверь, что DevCheck показывает их во вкладке «Контейнеры».',
    '- Перед переключением сохрани стартовый `index.html` и конфигурацию публикации для отката. Проверь рабочий стек отдельно, затем направь действующий HTTPS-адрес на него. Для приложения проксируй необходимые маршруты, API и ресурсы. Для статического проекта публикуй его собственный `index.html` и ресурсы.',
    '- Если заглушку обслуживает отдельный контейнер, останови его после переключения и исключи конфликт с рабочим стеком за порт или Unix-сокет при следующем запуске или пересборке из DevCheck. Проверь, что публичный адрес отдаёт новый проект и после штатного перезапуска его сервисов.',
    '',
    'Порядок работы',
    '1. Начни с проверок без изменений. Уточни целевой сервер и версию релиза, если они не определены. Найди README, инструкции deploy, конфигурацию сборки, миграций, контейнеров и прокси. Проверь наличие доступа, права, свободное место и текущую конфигурацию продакшена.',
    '2. Определи способ доставки кода и версию релиза. Используй существующий процесс проекта. Проверь, какие переменные нужны, и откуда их брать. Сохрани текущую конфигурацию и подготовь откат. Если затрагивается база данных, проверь резервную копию и порядок миграций.',
    '3. Разверни подтверждённый релиз и сообщай о ходе работы: подключение, подготовка, сборка, запуск и проверка. Если из текущей среды SSH недоступен, дай точные команды и укажи, в каком терминале их выполнить.',
    '4. Проверь состояние сервисов, логи и ответ сайта по HTTPS. Сообщи адрес и версию релиза, результаты проверок и точный способ отката.',
  ].join('\n')
}
