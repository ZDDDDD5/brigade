import type { OnboardingAnswers, OnboardingKey, OnboardingQuestion } from '@brigade/contracts'

/** Keep display text separate from the stable answer IDs used by the API. */
export const questionsZh = {
  role: {
    title: '你主要做什么工作？',
    options: {
      founder: '创始人',
      developer: '开发者',
      product: '产品管理',
      marketing: '市场营销',
      sales: '销售',
      support: '客户支持',
      operations: '运营',
      agency: '服务机构或自由职业者',
      other: '其他',
    },
  },
  teamSize: {
    title: '你的团队有多少人？',
    options: {
      solo: '只有我',
      '2-10': '2 至 10 人',
      '11-50': '11 至 50 人',
      '50-plus': '超过 50 人',
    },
  },
  firstWork: {
    title: '你想先让 AI 队友帮你做什么？',
    options: {
      support: '客户支持',
      code: '软件开发',
      marketing: '市场营销和搜索引擎优化',
      sales: '销售',
      operations: '运营和行政',
      other: '其他',
    },
  },
  heardFrom: {
    title: '你是怎么知道 DD Bot 的？',
    options: {
      twitter: 'X（Twitter）',
      linkedin: '领英（LinkedIn）',
      youtube: 'YouTube',
      reddit: 'Reddit',
      hacker_news: 'Hacker News',
      product_hunt: 'Product Hunt',
      google: 'Google 搜索',
      ai_assistant: 'ChatGPT 或其他 AI 助手',
      friend: '朋友推荐',
      other: '其他',
    },
  },
} satisfies {
  [K in OnboardingKey]: {
    title: string
    options: Record<Extract<OnboardingQuestion, { key: K }>['options'][number]['id'], string>
  }
}

export function optionsZh(question: OnboardingQuestion) {
  const labels: Record<string, string> = questionsZh[question.key].options
  return question.options.map(({ id }) => ({ id, label: labels[id]! }))
}

export function chiefFirstMessageZh(text: string, answers?: OnboardingAnswers | null) {
  const role = answers?.role?.id
  const size = answers?.teamSize?.id
  const work = answers?.firstWork?.id
  const context = [
    role && role !== 'other' && `工作角色：${questionsZh.role.options[role]}`,
    size && `团队规模：${questionsZh.teamSize.options[size]}`,
    work && work !== 'other' && `优先任务：${questionsZh.firstWork.options[work]}`,
  ]
    .filter(Boolean)
    .join('\n')
  return [text.trim(), context].filter(Boolean).join('\n\n')
}
