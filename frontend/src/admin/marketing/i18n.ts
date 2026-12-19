// Step 16.2 (A07.3): Strictly bilingual Tajik (primary) and Russian (secondary) copy.
import type { MarketingLocale } from "./types";

export interface MarketingCopy {
  readonly title: string;
  readonly subtitle: string;
  readonly channelsTitle: string;
  readonly channelSeparationNote: string;
  readonly materialsTitle: string;
  readonly verifiedBadge: string;
  readonly unverifiedBadge: string;
  readonly readyState: string;
  readonly blockedState: string;
  readonly publishedState: string;
  readonly draftState: string;
  readonly voluntaryShareTag: string;
  readonly emptyChannels: string;
  readonly emptyMaterials: string;
  readonly blockerLabels: Readonly<Record<string, string>>;
}

export const MARKETING_COPY: Record<MarketingLocale, MarketingCopy> = {
  tg: {
    title: "Маводҳои маркетингӣ ва каналҳои органикӣ (A07.3)",
    subtitle: "Нусхаҳои дузабона (TJ/RU), медиаи тасдиқшудаи маҳсулот ва каналҳои расмии Instagram/Telegram.",
    channelsTitle: "Каналҳои иҷозатдодашуда",
    channelSeparationNote: "Каналҳои органикӣ (@hskai.shop, @hskaishop) аз боти транзаксионӣ комилан ҷудо мебошанд.",
    materialsTitle: "Маводҳо ва нусхаҳо",
    verifiedBadge: "Тасдиқшуда",
    unverifiedBadge: "Тасдиқнашуда",
    readyState: "Омода",
    blockedState: "Маҳдудшуда (танҳо ин лоиҳа)",
    publishedState: "Нашршуда (тағйирнопазир)",
    draftState: "Лоиҳа",
    voluntaryShareTag: "Мубодилаи ихтиёрӣ (бе ID-и шахсӣ)",
    emptyChannels: "Ҳанӯз ягон канали органикӣ пайваст нашудааст.",
    emptyMaterials: "Ҳанӯз ягон маводи маркетингӣ сохта нашудааст.",
    blockerLabels: {
      missing_media_rights: "Ҳуқуқи истифодаи медиа тасдиқ нашудааст",
      unapproved_destination: "Канал ё ҳисоби интихобшуда тасдиқ нашудааст",
      missing_share_consent: "Ризоияти махсуси маркетингӣ барои ҳикояи муштарӣ лозим аст",
      personalized_share_identifier: "Дар мубодилаи ихтиёрӣ идентификатори шахсӣ манъ аст",
      invalid_public_link: "Пайванди кӯтоҳ фаъол нест ё вуҷуд надорад",
    },
  },
  ru: {
    title: "Маркетинговые материалы и органические каналы (A07.3)",
    subtitle: "Двуязычные версии (TJ/RU), проверенные медиа товаров и официальные каналы Instagram/Telegram.",
    channelsTitle: "Разрешённые каналы",
    channelSeparationNote: "Органические каналы (@hskai.shop, @hskaishop) строго отделены от транзакционного бота.",
    materialsTitle: "Материалы и версии",
    verifiedBadge: "Подтверждён",
    unverifiedBadge: "Не подтверждён",
    readyState: "Готов",
    blockedState: "Заблокирован (только этот черновик)",
    publishedState: "Опубликован (неизменяем)",
    draftState: "Черновик",
    voluntaryShareTag: "Добровольный шеринг (без личного ID)",
    emptyChannels: "Органические каналы ещё не подключены.",
    emptyMaterials: "Маркетинговые материалы ещё не созданы.",
    blockerLabels: {
      missing_media_rights: "Не подтверждены права на использование медиа",
      unapproved_destination: "Выбранный канал или аккаунт не подтверждён",
      missing_share_consent: "Для публикации истории клиента нужно отдельное согласие",
      personalized_share_identifier: "В добровольном шеринге запрещены персональные идентификаторы",
      invalid_public_link: "Короткая ссылка неактивна или не найдена",
    },
  },
};

export function getMarketingCopy(locale: MarketingLocale): MarketingCopy {
  return MARKETING_COPY[locale];
}
