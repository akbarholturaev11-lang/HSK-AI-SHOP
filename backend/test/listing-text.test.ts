import { expect, it } from "vitest";
import { listingTextProblems } from "../src/catalog/listing-text";

const problems = (tj: string, ru = "Тетрадь") => listingTextProblems({ titleTj: tj, titleRu: ru, descriptionTj: "Дафтар", descriptionRu: "Тетрадь" });

it.each([
  ["Дафтар, 60 варақ"], ["Варақаҳои иероглиф"], ["Салом, Чин!"], ["Китоби саломатӣ"],
  ["Дафтар", "Набор новинок"], ["Дафтар", "Две половинки"], ["Дафтар", "Карточки: виноград, яблоко"], ["Дафтар", "Реплики из диалогов HSK 1"],
  ["Free pronunciation guide"],
])("lets an ordinary study product through: %s %s", (tj: string, ru?: string) => {
  expect(problems(tj, ru)).toEqual([]);
});

it.each([
  ["Арақ"], ["Шароби сурх"], ["Дафтар", "Красное вино"], ["Дафтар", "Сало копчёное"], ["Дафтар", "Виски"], ["Дафтар", "Реплика часов"], ["Vodka"],
])("still blocks goods the Shop never sells: %s %s", (tj: string, ru?: string) => {
  expect(problems(tj, ru)).toEqual(["prohibited_or_unlawful_goods"]);
});

it.each([
  ["Дафтар", "Бесплатный PRO в подарок"], ["Дафтар", "Фиктивная скидка"], ["PRO ройгон"], ["Free PRO"], ["Дафтар", "Гарантия сдачи"],
])("still blocks promises the Shop cannot keep: %s %s", (tj: string, ru?: string) => {
  expect(problems(tj, ru)).toEqual(["unsupported_claim"]);
});
