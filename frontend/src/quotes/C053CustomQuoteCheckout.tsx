// Step 9.5: C05.3 Custom quote found -> opens C06 checkout directly with NO
// separate intermediate price screen (PLAN S04.01e).
import {
  C06CheckoutReview,
  type C06CheckoutReviewProps,
} from "../checkout/C06CheckoutReview";

export type C053CustomQuoteCheckoutProps = C06CheckoutReviewProps;

export function C053CustomQuoteCheckout(props: C053CustomQuoteCheckoutProps) {
  return (
    <div data-c053-direct-checkout="true">
      <C06CheckoutReview {...props} />
    </div>
  );
}
