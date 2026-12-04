import {
  siAndroid, siApachemaven, siAutoprefixer, siAxios, siCaddy, siComposer, siD3, siDjango,
  siDocker, siDotenv, siEsbuild, siEslint, siExpress, siFastapi, siFlask, siGo, siGradle,
  siHaproxy, siI18next, siJest, siKotlin, siLucide, siMaterialdesign, siMinio, siNestjs,
  siNextdotjs, siNginx, siNodedotjs, siNuxt, siOllama, siOpenjdk, siPhp, siPostgresql, siPython,
  siPinia, siPostcss, siPrettier, siRabbitmq, siReact, siRedis, siRust, siRustfs, siSimpleicons,
  siSpringboot, siSupabase, siSwagger, siTailwindcss, siTauri, siTypescript, siUnjs, siVite,
  siVitest, siVuedotjs, siZod,
} from 'simple-icons'
import type { TechnologySources } from '../../types/shared/inventory'
import { stackSections, type StackSection } from './projectTabs'

declare const __SIMPLE_ICON_SLUGS__: string[]

export interface Technology {
  logo?: { slug: string; hex: string } | string
  usage: Partial<Record<StackSection, string>>
}

const tanstackLogo = 'https://tanstack.com/favicon-light.svg'
const simpleIconSlugs = new Set(__SIMPLE_ICON_SLUGS__)
const i18nextUsage = { frontend: 'Переводы интерфейса и переключение языков.' }

const catalog: Record<string, Technology> = {
  'React': { logo: siReact, usage: { frontend: 'Компоненты и интерфейс веб-приложения.' } },
  'Vue': { logo: siVuedotjs, usage: { frontend: 'Компоненты и интерфейс веб-приложения.' } },
  'TanStack Start': { logo: tanstackLogo, usage: { frontend: 'Страницы и загрузка данных для интерфейса.', backend: 'Серверный рендеринг и серверные функции приложения.' } },
  'TanStack Router': { logo: tanstackLogo, usage: { frontend: 'Маршруты страниц и параметры навигации.' } },
  'TanStack Query': { logo: tanstackLogo, usage: { frontend: 'Загрузка, кэширование и обновление данных в интерфейсе.' } },
  'TanStack Charts': { logo: tanstackLogo, usage: { frontend: 'Графики и визуализация данных.' } },
  'Nuxt': { logo: siNuxt, usage: { frontend: 'Страницы и компоненты на Vue.', backend: 'Серверная часть и рендеринг страниц Nuxt.' } },
  'Nuxt I18n': { logo: 'https://i18n.nuxtjs.org/favicon.ico', usage: { frontend: 'Переводы интерфейса и локализация маршрутов Nuxt.' } },
  'Vue I18n': { logo: 'https://raw.githubusercontent.com/intlify/vue-i18n/master/assets/vue-i18n-logo.svg', usage: i18nextUsage },
  'i18next': { logo: siI18next, usage: i18nextUsage },
  'react-i18next': { logo: siI18next, usage: i18nextUsage },
  'Pinia': { logo: siPinia, usage: { frontend: 'Управление состоянием интерфейса Vue.' } },
  'Vue Router': { logo: 'https://router.vuejs.org/logo.svg', usage: { frontend: 'Маршруты страниц и навигация в Vue.' } },
  'Lucide React': { logo: siLucide, usage: { frontend: 'Иконки для компонентов React.' } },
  'Lucide Vue': { logo: siLucide, usage: { frontend: 'Иконки для компонентов Vue.' } },
  'Flowbite': { logo: 'https://raw.githubusercontent.com/themesberg/flowbite/main/static/images/logo-minimal.svg', usage: { frontend: 'Компоненты интерфейса на Tailwind CSS.' } },
  'Number Flow (Vue)': { logo: 'https://number-flow.barvian.me/favicon.ico', usage: { frontend: 'Анимация числовых значений в интерфейсе.' } },
  'Next.js': { logo: siNextdotjs, usage: { frontend: 'Страницы и компоненты на React.', backend: 'Серверная часть и рендеринг страниц Next.js.' } },
  'Tailwind CSS': { logo: siTailwindcss, usage: { frontend: 'Стили, отступы и адаптивная раскладка интерфейса.' } },
  'Spring Boot': { logo: siSpringboot, usage: { backend: 'Серверное приложение и HTTP API на Java.' } },
  'Java': { logo: siOpenjdk, usage: { backend: 'Язык серверного приложения.' } },
  'JVM': { logo: siOpenjdk, usage: { backend: 'Среда выполнения JVM-приложения.' } },
  'Nitro': { logo: 'https://api.iconify.design/unjs/nitro.svg', usage: { backend: 'Серверная сборка и обработка HTTP-запросов.' } },
  'Supabase': { logo: siSupabase, usage: { backend: 'Сервисы данных, аутентификации и хранения и клиентский API.' } },
  'Express': { logo: siExpress, usage: { backend: 'Маршруты и обработка HTTP-запросов в Node.js.' } },
  'NestJS': { logo: siNestjs, usage: { backend: 'Серверные модули, контроллеры и API в Node.js.' } },
  'nodemailer': { logo: 'https://nodemailer.com/img/nm_logo_200x136.png', usage: { backend: 'Отправка электронной почты из Node.js.' } },
  'ssh2': { usage: { backend: 'Клиент SSH для подключения к серверам.' } },
  'Go': { logo: siGo, usage: { backend: 'Язык приложения в модуле Go.' } },
  'PHP': { logo: siPhp, usage: { backend: 'Язык серверного приложения.' } },
  'Python': { logo: siPython, usage: { backend: 'Зависимости приложения на Python.' } },
  'PostgreSQL': { logo: siPostgresql, usage: { database: 'Реляционная база данных проекта.' } },
  'Redis': { logo: siRedis, usage: { database: 'Хранилище данных в оперативной памяти.' } },
  'Tauri': { logo: siTauri, usage: { native: 'Нативная оболочка для веб-интерфейса и связь с системными API.' } },
  'Rust': { logo: siRust, usage: { native: 'Код нативной части приложения.' } },
  'Docker': { logo: siDocker, usage: { infrastructure: 'Сборка образов и запуск сервисов в контейнерах.' } },
  'Nginx': { logo: siNginx, usage: { infrastructure: 'Веб-сервер для раздачи файлов и проксирования запросов.' } },
  'Caddy': { logo: siCaddy, usage: { infrastructure: 'HTTPS-вход и обратный прокси.' } },
  'HAProxy': { logo: siHaproxy, usage: { infrastructure: 'Балансировка нагрузки и проксирование трафика.' } },
  'RabbitMQ': { logo: siRabbitmq, usage: { infrastructure: 'Брокер сообщений для обмена данными между сервисами.' } },
  'Ollama': { logo: siOllama, usage: { infrastructure: 'Контейнер для запуска языковых моделей.' } },
  'MinIO': { logo: siMinio, usage: { infrastructure: 'S3-совместимое объектное хранилище.' } },
  'RustFS': { logo: siRustfs, usage: { infrastructure: 'S3-совместимое объектное хранилище.' } },
  'Node.js': { logo: siNodedotjs, usage: { tooling: 'Среда выполнения JavaScript для инструментов проекта.' } },
  'TypeScript': { logo: siTypescript, usage: { tooling: 'Типизация кода и проверка типов при разработке.' } },
  'Vite': { logo: siVite, usage: { tooling: 'Сервер разработки и сборка веб-ресурсов.' } },
  'PostCSS': { logo: siPostcss, usage: { tooling: 'Обработка CSS при сборке.' } },
  'Autoprefixer': { logo: siAutoprefixer, usage: { tooling: 'Добавление браузерных префиксов к CSS.' } },
  'Maven': { logo: siApachemaven, usage: { tooling: 'Управление зависимостями и сборка по pom.xml.' } },
  'Gradle': { logo: siGradle, usage: { tooling: 'Управление зависимостями и сборка проекта.' } },
  'Composer': { logo: siComposer, usage: { tooling: 'Управление зависимостями PHP.' } },
}

const packageLogos = new Map<string, NonNullable<Technology['logo']>>([
  ['react-dom', siReact], ['@tanstack/react-router-ssr-query', tanstackLogo],
  ['@tanstack/react-query-devtools', tanstackLogo], ['@tanstack/vue-query-devtools', tanstackLogo],
  ['@supabase/ssr', siSupabase], ['supabase', siSupabase], ['@types/react', siTypescript],
  ['@types/react-dom', siTypescript], ['@types/node', siTypescript],
  ['@vitejs/plugin-react', siVite], ['@vitejs/plugin-vue', siVite], ['@tailwindcss/vite', siTailwindcss],
  ['@tailwindcss/forms', siTailwindcss], ['@tailwindcss/typography', siTailwindcss],
  ['@nuxt/content', siNuxt], ['@nuxt/ui', siNuxt], ['@pinia/nuxt', siPinia],
  ['@iconify-json/lucide', siLucide], ['vue-tsc', siVuedotjs],
  ['@tauri-apps/api', siTauri], ['@tauri-apps/cli', siTauri], ['@tauri-apps/plugin-deep-link', siTauri],
  ['tauri', siTauri], ['tauri-build', siTauri], ['tauri-plugin-deep-link', siTauri],
  ['tauri-plugin-dialog', siTauri], ['tauri-plugin-fs', siTauri], ['tauri-plugin-log', siTauri],
  ['tauri-plugin-notification', siTauri], ['tauri-plugin-opener', siTauri],
  ['com.android.tools.build:gradle', siAndroid], ['org.jetbrains.kotlin:kotlin-gradle-plugin', siKotlin],
  ['com.google.android.material:material', siMaterialdesign],
  ['axios', siAxios], ['d3', siD3], ['django', siDjango], ['dotenv', siDotenv], ['esbuild', siEsbuild], ['eslint', siEslint],
  ['fastapi', siFastapi], ['flask', siFlask], ['jest', siJest], ['prettier', siPrettier],
  ['ofetch', siUnjs], ['simple-icons', siSimpleicons], ['swagger-ui-dist', siSwagger], ['vitest', siVitest], ['zod', siZod],
])

export function technology(name: string, stack: string[], sources?: TechnologySources): Technology {
  if (name === 'Node.js' && ['TanStack Start', 'Nitro', 'Nuxt', 'Next.js', 'NestJS', 'Express'].some(tag => stack.includes(tag))) {
    return { logo: siNodedotjs, usage: { backend: 'Среда выполнения серверного JavaScript.' } }
  }
  if (name === 'Rust' && !stack.includes('Tauri')) {
    return { logo: siRust, usage: { backend: 'Язык приложения в модуле Cargo.' } }
  }
  const known = Object.hasOwn(catalog, name) ? catalog[name] : undefined
  if (known?.logo) return known

  const slug = name.toLowerCase()
  const usage: Technology['usage'] = {}
  for (const section of Object.keys(stackSections) as StackSection[]) {
    if (sources?.sections?.includes(section)) {
      const target = section === 'native' && stack.includes('Rust') && !stack.includes('Tauri') && !name.includes(':')
        ? 'backend'
        : section
      usage[target] = 'Зависимость, объявленная в манифесте проекта.'
    }
  }
  return {
    logo: packageLogos.get(name)
      ?? (name.startsWith('androidx.') ? siAndroid : undefined)
      ?? (simpleIconSlugs.has(slug) ? `https://cdn.simpleicons.org/${slug}` : undefined),
    usage: known?.usage ?? (Object.keys(usage).length ? usage : { tooling: 'Обнаружено в манифестах проекта или контейнерах.' }),
  }
}
