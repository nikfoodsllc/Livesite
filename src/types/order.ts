// Orders are created as 'Credit Card'; the Stripe webhook replaces it with the method actually used
// (see lib/server/paymentMethodLabel.ts).
export type PaymentMethod =
  | 'Credit Card'
  | 'Cash on Delivery'
  | 'Apple Pay'
  | 'Google Pay'
  | 'Bank'
  | 'Link'
  | 'Klarna'
  | 'Zelle'
  | 'Other'
  // orders an admin enters as already paid can carry any method the admin typed (Check, Venmo, ...)
  | (string & {});

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'partially_delivered'
  | 'delivered'
  | 'cancelled';

export type PaymentStatus = 'unpaid' | 'paid' | 'failed' | 'refunded';

export type EmailStatus = 'pending' | 'sent' | 'failed' | 'retrying';

export interface EmailStatusInfo {
  status: EmailStatus;
  attempts: number;
  lastAttempt?: Date;
  error?: string;
  messageId?: string;
}

export interface FoodItemSnapshot {
  _id: string;
  name: string;
  price: number;
  image?: string;
  category?: string;
  description?: string;
  veg?: boolean;
  hasSpiceLevel?: boolean;
  spiceLevel?: string[];
  portions?: string[]; // Array of portion names (e.g., ["Full", "Half"])
  portionPrices?: number[];
  hasCombo?: boolean;
  sections?: Array<{
    _id: string;
    title: string;
    description?: string;
    selectedItems: Array<{
      _id: string;
      item: {
        _id: string;
        name: string;
        price: number;
      };
      portion?: string;
      /** How many of this item come with one combo (missing = 1) */
      quantity?: number;
      price: number;
      isDefault: boolean;
    }>;
  }>; // Combo sections for displaying combo selections
}

export interface OrderDayItem {
  food: FoodItemSnapshot;
  quantity: number;
  price: number;
  spiceLevel?: string;
  selectedPortion?: string; // Portion name (e.g., "Full", "Half")
  portions?: number; // Portion index for backwards compatibility
  isEcoFriendlyContainer?: boolean;
  ecoContainerCharge?: number;
  comboSelections?: Record<string, string[]>; // { sectionId: itemId[] }
  notes?: string;
  /** Set when an admin moved this item to another delivery date: the date it started with (business only, hidden from customers) */
  originalDeliveryDate?: string;
  /** Flat or day-wise item (decides which order cutoff applies). Set for admin-entered orders; otherwise worked out from the menu. */
  listingType?: 'flat' | 'day-wise';
  /** Admin-entered orders: the menu price of one item when the admin typed another price (the typed price is `price`, eco charge included) */
  priceEditedFrom?: number;
  /** 'upsell' when the customer added it on the checkout "Room for one more?" screen (shown to admins only) */
  addedFrom?: 'upsell';
}

export interface OrderDay {
  day: string; // e.g., "Monday", "Tuesday"
  deliveryDate: Date | string;
  actualDeliveryDate?: Date | string; // Calculated delivery date after clubbing logic
  items: OrderDayItem[];
  dayTotal: number;
}

export interface AddressSnapshot {
  street: string;
  apartment?: string;
  floor?: string;
  city: string;
  state: string;
  zipCode: string;
  landmark?: string;
  /** Gate / buzzer code captured at order time */
  entrance?: string;
}

export interface CustomerInfo {
  name: string;
  email: string;
  phone: string;
}

export interface DiscountInfo {
  amount: number;
  code: string;
}

export interface PaymentErrorInfo {
  code: string; // Stripe error code, e.g. 'card_declined', or 'canceled_*'
  declineCode?: string; // e.g. 'insufficient_funds'
  type?: string; // e.g. 'card_error'
  message: string;
  paymentMethodType?: string;
  at: Date | string;
}

export interface ClientPaymentError {
  stage: string; // where in the checkout it happened
  code?: string;
  declineCode?: string;
  type?: string;
  message: string;
  paymentIntentId?: string;
  at: Date | string;
}

export interface Order {
  _id?: string;
  orderId: string; // e.g., "#ORD-1234567890123"
  user?: string; // User ID
  items: OrderDay[];
  address: AddressSnapshot;
  customerInfo: CustomerInfo;
  subtotal: number;
  platformFee: number; // $1.00
  deliveryFee: number; // $10.00 or $0
  taxes: number; // 10% of subtotal
  tip: number; // User selected tip
  discount?: DiscountInfo;
  minOrderValue: number; // Minimum order value required for delivery
  totalPaid: number;
  currency: string; // 'usd' | 'inr'
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  stripePaymentIntentId?: string; // Only for card payments
  paymentError?: PaymentErrorInfo; // Latest failure/cancellation reported by Stripe
  paymentAttempts?: number; // Failed Stripe attempts (webhook count)
  clientPaymentErrors?: ClientPaymentError[]; // Last errors the checkout page reported (max 10)
  paymentActionRequiredAt?: Date | string; // Stripe asked for extra authentication (e.g. 3D Secure)
  storeCreditUsed?: number; // Store credit that paid part (or all) of this order, in dollars; the card was charged totalPaid minus this
  storeCreditState?: 'held' | 'applied' | 'released'; // held while the card payment is open, applied once paid, released when given back
  storeCreditReleasedAt?: Date | string;
  storeCreditHeldAt?: Date | string; // pay-link orders: when the customer applied credit on the pay page (business only)
  preCreditTotals?: { platformFee: number; taxes: number; totalPaid: number }; // link orders: fee, tax and total from before store credit was applied (business only)
  creditShortfall?: number; // dollars of store credit that could not be taken again when a retried payment succeeded (business only)
  creditsIssued?: Array<{ at: Date | string; by: string; note?: string; internalNote?: string; includeTax?: boolean; fee?: number; tip?: number; entireOrder?: boolean; amount: number; items: Array<{ line: number; item: number; name: string; quantity: number; amount: number }> }>; // Store credit an admin gave for items of this order
  creditEmail?: { sentAt: Date | string; messageId?: string }; // Last email telling the customer about credit (business only)
  refundedAmount?: number; // Total refunded so far, in dollars (a partial refund keeps the order active)
  stripeRefunds?: Array<{ id: string; amount: number; at: string; reason?: string; note?: string; status?: string }>; // Refunds made in Stripe with the note written on each (business only)
  refundedAt?: Date | string; // When the latest refund was recorded
  stripeFee?: number; // What Stripe charged us for this payment, in dollars (business only, never sent to customers)
  stripeNet?: number; // Amount that reached our balance after Stripe's fee, in dollars (business only)
  deliveryMessages?: string[]; // Cart clubbing messages
  hasReview?: boolean; // Whether this order has been reviewed
  channel?: 'web' | 'mobile'; // Where the customer placed the order: the website or the app (iPhone or Android) (absent on older orders = website; admin-entered orders have `source`)
  appPlatform?: 'ios' | 'android'; // Which app, for app orders (absent on app orders from before Android = iPhone)
  source?: 'admin'; // Entered by an admin for the customer (a phone or in-person order); absent for website orders
  createdByAdmin?: string; // Admin user id (business only)
  paymentLinkTokenHash?: string; // SHA-256 of the secret in the customer's pay link (business only)
  paymentLinkToken?: string; // the secret itself, so an admin can copy or re-send the SAME link (business only; removed when the order is paid or cancelled)
  paymentLinkSentAt?: Date | string; // When the pay link (or the Zelle instructions) was last emailed
  /** Admin-entered order the customer pays by Zelle: unpaid until an admin marks it paid (no Stripe payment behind it) */
  zellePending?: boolean;
  /** Admin-entered order that counts in the kitchen, packing and delivery reports and goes to OptimoRoute even though it is not paid yet */
  countBeforePayment?: boolean;
  /** Set on a failed or unpaid WEBSITE order when an admin made an offline order (pay link) for the same customer from it: which order and when (business only) */
  offlineFollowUp?: { orderId: string; at: Date; by?: string };
  /** Set on an admin-entered order that was started from a failed or unpaid website order: that order's number (business only) */
  rebuiltFromOrderId?: string;
  /**
   * Set on an admin-entered order made from a catering request (Admin > Catering > Create offline order): the request's id (business only).
   * Such an order never goes to OptimoRoute and is left out of the kitchen, packing and delivery reports.
   */
  cateringRequestId?: string;
  /** Set when an admin counted the order from the Orders table: who and when */
  countedByAdmin?: string;
  countedAt?: Date;
  /** Which push notifications were already sent for this order (event -> when), so none goes out twice */
  pushLog?: Record<string, Date>;
  offlinePaymentNote?: string; // How an order was paid outside the website (cash, Zelle, ...)
  /** 'intl' = the 6% + $0.30 Platform Fee: the customer ordered in the mobile app from an App Store outside the US, or paid with a card issued outside the US; missing = the ordinary fee. Business only. */
  feeRegion?: 'us' | 'intl';
  /** The country of the card the customer paid with, as Stripe reported it when they pressed Pay (missing for Link and older orders). Business only. */
  cardCountry?: string;
  /** That App Store's country (3-letter code), for the same orders. Business only. */
  storeCountry?: string;
  platformFeeWaived?: boolean; // The admin dropped the Platform Fee on this order
  paidAt?: Date | string; // When payment was recorded (offline orders)
  emailStatus?: EmailStatusInfo; // Track order confirmation email status
  paymentFailedEmailStatus?: EmailStatusInfo; // Track payment failed email status
  /** For a Partially Delivered order: each delivery day and whether it is delivered (added when the order is sent to the customer; no failure details) */
  deliveryProgress?: Array<{ date: string; delivered: boolean }>;
  addressChanges?: Array<{ at: Date | string; by: { id: string; name?: string }; changes: Record<string, [string, string]> }>; // An admin changed the delivery address (business only)
  reschedules?: Array<{ at: Date | string; by: { id: string; name?: string }; newDate?: string; changes: Array<{ line: number; item: number; name: string; foodId?: string; quantity: number; menuDate: string; fromDeliveryDate: string; toDate: string }> }>; // An admin moved item delivery dates (business only)
  rescheduleEmail?: { sentAt: Date | string; by: { id: string; name?: string }; messageId?: string; count: number }; // The customer was told about it (business only)
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface CheckoutFormData {
  name: string;
  email: string;
  phone: string;
  paymentMethod: PaymentMethod;
  tipPercentage: number; // 0, 5, 10, or 15
}

export interface OrderTotals {
  subtotal: number;
  platformFee: number;
  deliveryFee: number;
  taxes: number;
  tip: number;
  discount: number;
  total: number;
}

export interface OrderReview {
  _id?: string;
  orderId: string;
  user: string; // User ID
  rating: number; // 1-5 stars
  comment?: string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}
