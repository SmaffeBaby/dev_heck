import {
  siApachemaven, siCaddy, siComposer, siDocker, siExpress, siGo, siGradle, siMinio, siNestjs,
  siNextdotjs, siNginx, siNodedotjs, siNuxt, siOllama, siOpenjdk, siPhp, siPostgresql, siPython,
  siRabbitmq, siReact, siRedis, siRust, siRustfs, siSpringboot, siSupabase, siTailwindcss,
  siTanstack, siTauri, siTypescript, siVite, siVuedotjs,
} from 'simple-icons'
import type { StackSection } from './projectTabs'

export interface Technology {
  logo?: { path: string; hex: string }
  usage: Partial<Record<StackSection, string>>
}

const catalog: Record<string, Technology> = {
  'React': { logo: siReact, usage: { frontend: 'Компоненты и интерфейс веб-приложения.' } },
  'Vue': { logo: siVuedotjs, usage: { frontend: 'Компоненты и интерфейс веб-приложения.' } },
  'TanStack Start': { logo: siTanstack, usage: { frontend: 'Страницы и загрузка данных для интерфейса.', backend: 'Серверный рендеринг и серверные функции приложения.' } },
  'TanStack Router': { logo: siTanstack, usage: { frontend: 'Маршруты страниц и параметры навигации.' } },
  'TanStack Query': { logo: siTanstack, usage: { frontend: 'Загрузка, кэширование и обновление данных в интерфейсе.' } },
  'Nuxt': { logo: siNuxt, usage: { frontend: 'Страницы и компоненты на Vue.', backend: 'Серверная часть и рендеринг страниц Nuxt.' } },
  'Next.js': { logo: siNextdotjs, usage: { frontend: 'Страницы и компоненты на React.', backend: 'Серверная часть и рендеринг страниц Next.js.' } },
  'Tailwind CSS': { logo: siTailwindcss, usage: { frontend: 'Стили, отступы и адаптивная раскладка интерфейса.' } },
  'Spring Boot': { logo: siSpringboot, usage: { backend: 'Серверное приложение и HTTP API на Java.' } },
  'Java': { logo: siOpenjdk, usage: { backend: 'Язык серверного приложения.' } },
  'JVM': { logo: siOpenjdk, usage: { backend: 'Среда выполнения JVM-приложения.' } },
  'Nitro': { usage: { backend: 'Серверная сборка и обработка HTTP-запросов.' } },
  'Supabase': { logo: siSupabase, usage: { backend: 'Сервисы данных, аутентификации и хранения и клиентский API.' } },
  'Express': { logo: siExpress, usage: { backend: 'Маршруты и обработка HTTP-запросов в Node.js.' } },
  'NestJS': { logo: siNestjs, usage: { backend: 'Серверные модули, контроллеры и API в Node.js.' } },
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
  'RabbitMQ': { logo: siRabbitmq, usage: { infrastructure: 'Брокер сообщений для обмена данными между сервисами.' } },
  'Ollama': { logo: siOllama, usage: { infrastructure: 'Контейнер для запуска языковых моделей.' } },
  'MinIO': { logo: siMinio, usage: { infrastructure: 'S3-совместимое объектное хранилище.' } },
  'RustFS': { logo: siRustfs, usage: { infrastructure: 'S3-совместимое объектное хранилище.' } },
  'Node.js': { logo: siNodedotjs, usage: { tooling: 'Среда выполнения JavaScript для инструментов проекта.' } },
  'TypeScript': { logo: siTypescript, usage: { tooling: 'Типизация кода и проверка типов при разработке.' } },
  'Vite': { logo: siVite, usage: { tooling: 'Сервер разработки и сборка веб-ресурсов.' } },
  'Maven': { logo: siApachemaven, usage: { tooling: 'Управление зависимостями и сборка по pom.xml.' } },
  'Gradle': { logo: siGradle, usage: { tooling: 'Управление зависимостями и сборка проекта.' } },
  'Composer': { logo: siComposer, usage: { tooling: 'Управление зависимостями PHP.' } },
}

export function technology(name: string, stack: string[]): Technology {
  if (name === 'Node.js' && ['TanStack Start', 'Nitro', 'Nuxt', 'Next.js', 'NestJS', 'Express'].some(tag => stack.includes(tag))) {
    return { logo: siNodedotjs, usage: { backend: 'Среда выполнения серверного JavaScript.' } }
  }
  if (name === 'Rust' && !stack.includes('Tauri')) {
    return { logo: siRust, usage: { backend: 'Язык приложения в модуле Cargo.' } }
  }
  return catalog[name] ?? { usage: { tooling: 'Обнаружено в манифестах проекта или контейнерах.' } }
}
