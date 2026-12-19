import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ShopAboutGuide, ShopIosGuide } from "../src/account/shop-customer/AccountGuides";

it("publishes short purchase and privacy explanations but not legal-policy completion claims", () => {
  const ru = renderToStaticMarkup(<ShopAboutGuide lang="ru" goBack={() => {}}/>);
  expect(ru).toContain("HSK AI SHOP");
  expect(ru).toContain("Условия покупки");
  expect(ru).toContain("Конфиденциальность");
  expect(ru).toContain("не полный текст");
  expect(ru.match(/<button/g)).toHaveLength(1);
});

it("distinguishes Home Screen installation from permission or test notification sending", () => {
  const tj = renderToStaticMarkup(<ShopIosGuide lang="tj" bell={null} openChannels={() => {}}/>);
  expect(tj.match(/<li /g)).toHaveLength(4);
  expect(tj).toContain("Хабарҳои санҷишӣ ҳоло фиристода намешаванд");
  expect(tj).toContain("Санҷиши расонидани хабар дастрас нест");
  expect(tj.match(/<button/g)).toHaveLength(1);
});
