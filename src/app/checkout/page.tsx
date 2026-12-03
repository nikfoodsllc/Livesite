'use client';

import React, { useCallback, useState, useEffect, useRef } from 'react';
import {
  Box,
  Container,
  Typography,
  Button,
  CircularProgress,
  Alert,
  Paper,
  Dialog,
  DialogContent,
  DialogActions,
} from '@mui/material';
import { useRouter } from 'next/navigation';
import { loadStripe } from '@stripe/stripe-js';
import UpsellSheet from '@/components/checkout/UpsellSheet';
import { Elements } from '@stripe/react-stripe-js';
import type { StripeElementsOptions } from '@stripe/stripe-js';
import { IconShoppingCart, IconLock } from '@tabler/icons-react';
import { useCart } from '@/contexts/CartContext';
import { useAuth } from '@/contexts/AuthContext';
import { useHeader } from '@/contexts/HeaderContext';
import { useApiClient } from '@/hooks/useApiClient';
import ContactInfoSection, { ContactInfoSectionRef } from '@/components/checkout/ContactInfoSection';
import PaymentMethodSection from '@/components/checkout/PaymentMethodSection';
import CheckoutPaymentDetails, {
  CheckoutPaymentDetailsHandle,
} from '@/components/checkout/CheckoutPaymentDetails';
import TipSection from '@/components/checkout/TipSection';
import DeliveryAddressDisplay from '@/components/checkout/DeliveryAddressDisplay';
import DeliveryInstructionsSection from '@/components/checkout/DeliveryInstructionsSection';
import AddressSelectionDialog from '@/components/checkout/AddressSelectionDialog';
import CheckoutOrderSummary from '@/components/checkout/CheckoutOrderSummary';
import StoreCreditSection from '@/components/checkout/StoreCreditSection';
import { PaymentMethod } from '@/types/order';
import { Cart } from '@/types/cart';
import { IAddress } from '@/types/auth';
import { ZipcodeConfig } from '@/types/zipcode';
import * as localCart from '@/lib/localStorageCart';
import { emptyCartEverywhere } from '@/lib/cartSync';
import { closedItemsNotice, outOfStockNotice, parseClosedItems, parseOutOfStock } from '@/lib/closedDaysNotice';
import { calculateDeliveryDates, type DayDeliveryInfo } from '@/lib/deliveryCalculator';
import { DEFAULT_MIN_CART_VALUE } from '@/lib/cartLogic';
import { reportPaymentError } from '@/lib/checkout/reportPaymentError';
import { trackAddPaymentInfo, trackBeginCheckout, trackCutoffRemoval } from '@/lib/analytics';
import { planCreditForOrder, toCents, toDollars } from '@/lib/storeCredit';
import { calculateTipAmount } from '@/lib/orderHelpers';

/**
 * Interface for error summary items
 */
interface ErrorSummary {
  field: string;
  message: string;
}

const stripePromise = loadStripe(
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || ''
);

const stripeAppearance: StripeElementsOptions['appearance'] = {
  theme: 'stripe',
  variables: {
    colorPrimary: '#B8893B',
  },
  rules: {
    // Stripe has no icon-size setting; the payment method rows (label + icons, incl. the
    // Apple Pay logo) scale with this font size (14px default -> Apple Pay logo 26x17 becomes
    // 38x24). It does not change the text inside the card form.
    '.AccordionItem': {
      fontSize: '20px',
    },
  },
};

/** The instructions the way the server stores them: one line, trimmed, at most 100 characters. */
function cleanInstructionsText(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 30);
}

/**
 * Checkout details (address, contact, tip) before Stripe Payment Element step
 */
interface CheckoutFormContentProps {
  cart: Cart;
  name: string;
  email: string;
  phone: string;
  deliveryInstructions: string;
  onDeliveryInstructionsChange: (value: string) => void;
  paymentMethod: PaymentMethod;
  tipPercentage: number;
  customTip: number | null;
  errors: {
    name?: string;
    email?: string;
    phone?: string;
  };
  userAddresses: IAddress[];
  onNameChange: (value: string) => void;
  onEmailChange: (value: string) => void;
  onPhoneChange: (value: string) => void;
  onPhoneError: (error: string | null) => void;
  smsOptIn: boolean;
  onSmsChange?: (value: boolean) => void;
  onPaymentMethodChange: (method: PaymentMethod) => void;
  onTipChange: (percentage: number) => void;
  onCustomTipChange: (amount: number | null) => void;
  onPlaceOrder: () => Promise<void>;
  onOpenAddressDialog: () => void;
  contactInfoRef: React.RefObject<ContactInfoSectionRef | null>;
  addressesLoading?: boolean;
  showAddressDialog?: boolean;
  onAddressSelect?: (addressId: string) => Promise<void>;
  onCloseAddressDialog?: () => void;
  isAuthenticated: boolean;
  onLoginClick: () => void;
  onSignupClick: () => void;
  zipcodeConfig: ZipcodeConfig | null;
  paymentClientSecret: string | null;
  pendingOrderId: string | null;
  isInitializingPayment: boolean;
  paymentFormRef: React.RefObject<CheckoutPaymentDetailsHandle | null>;
  onPaymentSuccess: (orderId: string) => Promise<void>;
  onPaymentError: (message: string) => void;
  isPaymentSubmitting: boolean;
  onPaymentSubmittingChange: (value: boolean) => void;
  cardDetailsComplete: boolean;
  onCardDetailsChange: (complete: boolean) => void;
  /** goes up each time the server changed the amount of the payment (tip, fees), so the payment form refreshes its copy of the amount */
  paymentAmountVersion: number;
  /** Store credit the customer has (dollars), whether it is switched on, how much this order uses, and whether it pays for everything */
  creditBalance: number;
  useCredit: boolean;
  onUseCreditChange: (value: boolean) => void;
  creditApplied: number;
  coveredByCredit: boolean;
  creditLocked: boolean;
  /** Platform Fee, tax and total once the store credit is applied (the fee follows only the card part) */
  creditedTotals: { platformFee: number; tax: number; total: number } | null;
}

function CheckoutFormContent({
  cart,
  name,
  email,
  phone,
  deliveryInstructions,
  onDeliveryInstructionsChange,
  paymentMethod,
  tipPercentage,
  customTip,
  errors,
  userAddresses,
  onNameChange,
  onEmailChange,
  onPhoneChange,
  onPhoneError,
  smsOptIn,
  onSmsChange,
  onPaymentMethodChange,
  onTipChange,
  onCustomTipChange,
  onPlaceOrder,
  onOpenAddressDialog,
  contactInfoRef,
  addressesLoading,
  showAddressDialog,
  onAddressSelect,
  onCloseAddressDialog,
  isAuthenticated,
  onLoginClick,
  onSignupClick,
  zipcodeConfig,
  paymentClientSecret,
  pendingOrderId,
  isInitializingPayment,
  paymentFormRef,
  onPaymentSuccess,
  onPaymentError,
  isPaymentSubmitting,
  onPaymentSubmittingChange,
  cardDetailsComplete,
  onCardDetailsChange,
  paymentAmountVersion,
  creditBalance,
  useCredit,
  onUseCreditChange,
  creditApplied,
  coveredByCredit,
  creditLocked,
  creditedTotals,
}: CheckoutFormContentProps) {
  const calculateTotals = () => {
    const subtotal = cart.subtotal;
    const platformFee = creditedTotals ? creditedTotals.platformFee : cart.platformFee;
    const deliveryFee = cart.deliveryFee;
    const tax = creditedTotals ? creditedTotals.tax : cart.tax;
    const tip = customTip !== null ? customTip : calculateTipAmount(subtotal, tipPercentage);
    const discount = cart.appliedCoupon?.discountAmount || 0;
    const total = toDollars(toCents(subtotal) + toCents(platformFee) + toCents(deliveryFee) + toCents(tax) + toCents(tip) - toCents(discount));

    return {
      subtotal,
      platformFee,
      deliveryFee,
      tax,
      tip,
      discount,
      total,
    };
  };

  const totals = calculateTotals();

  // Calculate delivery dates
  console.log('=== DELIVERY DATE CALCULATION START ===');
  console.log('Cart days:', cart.days);
  console.log('Number of cart days:', cart.days.length);
  console.log('Cart days details:', cart.days.map(d => ({
    date: d.date,
    day: d.day,
    dayTotal: d.dayTotal,
    itemsCount: d.items.length
  })));

  const deliveryCalculation = calculateDeliveryDates(cart.days, zipcodeConfig?.minCartValue || DEFAULT_MIN_CART_VALUE);
  console.log('Raw delivery calculation result:', deliveryCalculation);

  const deliveryCalculations: DayDeliveryInfo[] = deliveryCalculation.deliveryDays;
  console.log('Delivery calculations array:', deliveryCalculations);
  console.log('Number of delivery calculations:', deliveryCalculations.length);
  console.log('=== DELIVERY DATE CALCULATION END ===');

  const handlePlaceOrderClick = async () => {
    try {
      await onPlaceOrder();
    } catch {
      // Validation and API errors are already shown in the UI
    }
  };

  const isBusy = isInitializingPayment || isPaymentSubmitting;
  const canShowPaymentDetails = paymentMethod === 'Credit Card';

  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', md: '1fr 400px' },
        gap: 3,
      }}
    >
      {/* Left column - Forms */}
      <Box>
        {/* Delivery Address */}
        <DeliveryAddressDisplay
          address={cart.selectedAddress}
          onChangeAddress={onOpenAddressDialog}
          addresses={userAddresses}
          isAuthenticated={isAuthenticated}
          onLoginClick={onLoginClick}
          onSignupClick={onSignupClick}
        />

        {/* Delivery instructions: on this order, and kept on the selected address */}
        {cart.selectedAddress && !cart.selectedAddress._id?.startsWith('zipcode-') && (
          <DeliveryInstructionsSection
            value={deliveryInstructions}
            onChange={onDeliveryInstructionsChange}
            saved={Boolean(cart.selectedAddress._id)}
          />
        )}

        {/* Contact Information */}
        <ContactInfoSection
          ref={contactInfoRef}
          name={name}
          email={email}
          phone={phone}
          onNameChange={onNameChange}
          onEmailChange={onEmailChange}
          onPhoneChange={onPhoneChange}
          onPhoneError={onPhoneError}
          smsOptIn={smsOptIn}
          onSmsChange={onSmsChange}
          errors={errors}
        />

        {/* Payment Method */}
        {/* <PaymentMethodSection
          selectedMethod={paymentMethod}
          onMethodChange={onPaymentMethodChange}
        /> */}

        {/* Store credit: only when the customer has some */}
        {creditBalance > 0 && (
          <StoreCreditSection
            balance={creditBalance}
            applied={creditApplied}
            checked={useCredit}
            onChange={onUseCreditChange}
            locked={creditLocked}
          />
        )}

        {/* Stripe payment details — inline below payment method */}
        {canShowPaymentDetails && (
          <>
            {isInitializingPayment && !paymentClientSecret && (
              <Paper
                elevation={0}
                sx={{
                  p: 3,
                  mb: 3,
                  border: '1px solid #EDEDED',
                  borderRadius: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1.5,
                }}
              >
                <CircularProgress size={22} sx={{ color: '#8A6420' }} />
                <Typography variant="body2" sx={{ color: '#666' }}>
                  Loading payment options…
                </Typography>
              </Paper>
            )}
            {paymentClientSecret && (
              <Elements
                stripe={stripePromise}
                key={paymentClientSecret}
                options={{
                  clientSecret: paymentClientSecret,
                  appearance: stripeAppearance,
                }}
              >
                <CheckoutPaymentDetails
                  ref={paymentFormRef}
                  orderId={pendingOrderId}
                  clientSecret={paymentClientSecret}
                  name={name}
                  email={email}
                  phone={phone}
                  onPaymentSuccess={onPaymentSuccess}
                  onPaymentError={onPaymentError}
                  isSubmitting={isPaymentSubmitting}
                  onSubmittingChange={onPaymentSubmittingChange}
                  onCardDetailsChange={onCardDetailsChange}
                  amountVersion={paymentAmountVersion}
                />
              </Elements>
            )}
          </>
        )}

        {/* Tip Section */}
        <TipSection
          selectedTipPercentage={tipPercentage}
          customTip={customTip}
          onTipChange={onTipChange}
          onCustomTipChange={onCustomTipChange}
          subtotal={totals.subtotal}
        />

        {/* Place Order Button (Mobile) */}
        <Box sx={{ display: { xs: 'block', md: 'none' }, mb: 3 }}>
          {!isBusy && !cart.canCheckout && (
            <Alert severity="warning" sx={{ mb: 1.5 }}>
              Minimum order value required. Add more items to proceed.
            </Alert>
          )}

          <Button
            fullWidth
            variant="contained"
            size="large"
            onClick={handlePlaceOrderClick}
            disabled={
              isBusy ||
              !cart.canCheckout ||
              (paymentMethod === 'Credit Card' && !cardDetailsComplete && !coveredByCredit)
            }
            startIcon={
              isBusy ? (
                <CircularProgress size={20} sx={{ color: '#fff' }} />
              ) : (
                <IconShoppingCart size={20} />
              )
            }
            sx={{
              bgcolor: '#1F1712',
              color: '#F6D58E',
              py: 1.5,
              fontSize: '16px',
              fontWeight: 600,
              '&:hover': {
                bgcolor: '#8A6420',
              },
              '&:disabled': {
                bgcolor: '#ccc',
                color: '#666',
              },
            }}
          >
            {isPaymentSubmitting
              ? 'Processing…'
              : isInitializingPayment
                ? 'Preparing payment…'
                : coveredByCredit
                  ? 'Place order'
                  : `Pay $${Math.max(0, totals.total - creditApplied).toFixed(2)}`}
          </Button>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 0.5,
              mt: 1,
            }}
          >
            <IconLock size={14} style={{ color: '#666' }} />
            <Typography variant="caption" sx={{ color: '#666' }}>
              Secure checkout
            </Typography>
          </Box>
        </Box>
      </Box>

      {/* Right column - Order Summary */}
      <Box>
        <CheckoutOrderSummary
          cartDays={cart.days}
          subtotal={totals.subtotal}
          platformFee={totals.platformFee}
          deliveryFee={totals.deliveryFee}
          tax={totals.tax}
          tip={totals.tip}
          discount={totals.discount}
          total={totals.total}
          deliveryCalculations={deliveryCalculations}
          discountCode={cart.appliedCoupon?.code}
          storeCredit={creditApplied}
        />

        {/* Place Order Button (Desktop) */}
        {!isBusy && !cart.canCheckout && (
          <Alert severity="warning" sx={{ display: { xs: 'none', md: 'block' }, mb: 1.5 }}>
            Minimum order value required. Add more items to proceed.
          </Alert>
        )}

        <Button
          fullWidth
          variant="contained"
          size="large"
          onClick={handlePlaceOrderClick}
          disabled={
            isBusy ||
            !cart.canCheckout ||
            (paymentMethod === 'Credit Card' && !cardDetailsComplete && !coveredByCredit)
          }
          startIcon={
            isBusy ? (
              <CircularProgress size={20} sx={{ color: '#fff' }} />
            ) : (
              <IconShoppingCart size={20} />
            )
          }
          sx={{
            display: { xs: 'none', md: 'block' },
            mt: 2,
            bgcolor: '#1F1712',
            color: '#F6D58E',
            py: 1.5,
            fontSize: '16px',
            fontWeight: 600,
            '&:hover': {
              bgcolor: '#8A6420',
            },
            '&:disabled': {
              bgcolor: '#ccc',
              color: '#666',
            },
          }}
        >
          {isPaymentSubmitting
            ? 'Processing…'
            : isInitializingPayment
              ? 'Preparing payment…'
              : coveredByCredit
                ? 'Place order'
                : `Pay $${Math.max(0, totals.total - creditApplied).toFixed(2)}`}
        </Button>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 0.5,
            mt: 1,
          }}
        >
          <IconLock size={14} style={{ color: '#666' }} />
          <Typography variant="caption" sx={{ color: '#666' }}>
            Secure checkout
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}

export default function CheckoutPage() {
  // "Room for one more?" (upsell items not in the cart, once per visit) sits outside the page's loading / empty views, which
  // replace the page while the cart reloads (adding an item reloads it)
  return (
    <>
      <UpsellSheet />
      <CheckoutPageContent />
    </>
  );
}

function CheckoutPageContent() {
  const router = useRouter();
  const { cart, isLoading: cartLoading, refreshCart, updateAddress, zipcodeConfig, selectedAddressId } = useCart();
  const { user, isLoading: authLoading, refreshUser } = useAuth();
  // the profile saved in this browser can be older than the server's (a phone saved by the last order, say): get the current one
  const checkoutUserId = user?.id;
  useEffect(() => {
    if (checkoutUserId) void refreshUser();
  }, [checkoutUserId, refreshUser]);
  const { openLoginDialog, closeLoginDialog, openSignupDialog, closeSignupDialog, openForgotPasswordDialog, closeForgotPasswordDialog } = useHeader();
  const { authenticatedFetch } = useApiClient();

  // Form state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  // text-message box: starts unticked; ticked from the start only when the customer already agreed for this very number
  const [smsConsent, setSmsConsent] = useState<{ optedIn: boolean; phone: string | null } | null>(null);
  const [smsTouched, setSmsTouched] = useState<boolean | null>(null);
  const phoneDigits = phone.replace(/\D/g, '').slice(-10);
  // the box is never ticked for the customer; when they already agreed for this very number it is not shown at all
  const smsAlreadyOn = Boolean(smsConsent?.optedIn && smsConsent.phone && smsConsent.phone === phoneDigits);
  const smsChecked = smsTouched === true;
  const handleSmsChange = (value: boolean) => setSmsTouched(value);
  // delivery instructions of this order (start from the ones saved on the selected address)
  const [deliveryInstructions, setDeliveryInstructions] = useState('');
  const instructionsAddressIdRef = useRef<string | null>(null);
  // what the pending order was created with, so a change before a payment retry can be sent along
  const sentInstructionsRef = useRef<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Credit Card');
  const [tipPercentage, setTipPercentage] = useState(10);
  // a tip typed in dollars; when set it replaces the percentage
  const [customTip, setCustomTip] = useState<number | null>(null);
  const [orderCompleted, setOrderCompleted] = useState(false);
  const [error, setError] = useState('');
  // Red banner about days in the cart that ordering has closed for (stays until dismissed)
  const [closedNotice, setClosedNotice] = useState<string | null>(null);

  // Address dialog states
  const [showAddressDialog, setShowAddressDialog] = useState(false);
  const [userAddresses, setUserAddresses] = useState<IAddress[]>([]);
  const [addressesLoading, setAddressesLoading] = useState(false);

  // Form validation errors
  const [errors, setErrors] = useState<{
    name?: string;
    email?: string;
    phone?: string;
  }>({});

  const [paymentClientSecret, setPaymentClientSecret] = useState<string | null>(null);
  // goes up each time the server updated the amount of the payment; the Stripe form (and Apple Pay) then fetches the new amount
  const [paymentAmountVersion, setPaymentAmountVersion] = useState(0);
  const [paymentIntentId, setPaymentIntentId] = useState<string | null>(null);
  // the newest payment id at once (state only updates on the next render), and the request that is making one: a second request while the
  // first is on its way waits for it and uses its payment instead of making another (that used to leave a second "Incomplete" payment in Stripe)
  const paymentIntentIdRef = useRef<string | null>(null);
  const intentCreateRef = useRef<Promise<void> | null>(null);
  const rememberPaymentIntentId = useCallback((id: string | null) => {
    paymentIntentIdRef.current = id;
    setPaymentIntentId(id);
  }, []);
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  // store credit: what the customer has, whether it is switched on, and what the server last said this checkout uses
  const [creditBalance, setCreditBalance] = useState(0);
  // the balance has been asked for (the card session waits for it, so it is created with the right amount)
  const [creditLoaded, setCreditLoaded] = useState(false);
  const [useCredit, setUseCredit] = useState(true);
  const [serverCredit, setServerCredit] = useState<{ applied: number; covered: boolean; platformFee?: number; tax?: number; total?: number } | null>(null);
  // a card issued outside the US (found when Pay was pressed): the server's higher Platform Fee, tax and total, shown instead of the cart's
  const [foreignTotals, setForeignTotals] = useState<{ platformFee: number; tax: number; total: number } | null>(null);
  const foreignTotalsRef = useRef(foreignTotals);
  foreignTotalsRef.current = foreignTotals;
  // the box asking the customer to pay the new total (nothing is charged until they press Pay again)
  const [foreignNotice, setForeignNotice] = useState(false);
  const paidWithCreditRef = useRef(false);
  const [isInitializingPayment, setIsInitializingPayment] = useState(false);
  const [isPaymentSubmitting, setIsPaymentSubmitting] = useState(false);
  const cartForAnalytics = useRef(cart);
  cartForAnalytics.current = cart;
  const handlePaymentSubmittingChange = useCallback((value: boolean) => {
    setIsPaymentSubmitting(value);
    if (value && cartForAnalytics.current) trackAddPaymentInfo(cartForAnalytics.current);
  }, []);
  // Google Analytics: the checkout was opened with items
  const hasCheckoutItems = Boolean(cart && cart.days.length > 0);
  useEffect(() => {
    if (hasCheckoutItems && cartForAnalytics.current) trackBeginCheckout(cartForAnalytics.current);
  }, [hasCheckoutItems]);

  // Validation error summary shown when Place Order is clicked
  const [validationErrors, setValidationErrors] = useState<ErrorSummary[]>([]);
  const [showValidationErrors, setShowValidationErrors] = useState(false);

  // Form container ref for scroll behavior
  const formContainerRef = useRef<HTMLDivElement>(null);
  const contactInfoRef = useRef<ContactInfoSectionRef>(null);

  // what the customer already chose about text messages (the box stays unticked when they never agreed)
  useEffect(() => {
    if (!user) return;
    let alive = true;
    (async () => {
      try {
        const response = await authenticatedFetch('/api/account/sms-consent');
        const body = await response.json().catch(() => ({}));
        if (alive && response.ok) setSmsConsent({ optedIn: Boolean(body?.data?.optedIn), phone: body?.data?.phone ?? null });
      } catch {
        /* the box simply stays unticked */
      }
    })();
    return () => {
      alive = false;
    };
  }, [user, authenticatedFetch]);
  const paymentFormRef = useRef<CheckoutPaymentDetailsHandle>(null);

  const [cardDetailsComplete, setCardDetailsComplete] = useState(false);

  // Error summary for displaying all validation errors
  const getErrorSummary = useCallback((): ErrorSummary[] => {
    const summary: ErrorSummary[] = [];

    if (errors.name) {
      summary.push({ field: 'name', message: errors.name });
    }
    if (errors.email) {
      summary.push({ field: 'email', message: errors.email });
    }
    if (errors.phone) {
      summary.push({ field: 'phone', message: errors.phone });
    }

    return summary;
  }, [errors]);

  // Check if address is complete (not zipcode-derived)
  const isAddressComplete = useCallback((address: any): boolean => {
    if (!address) return false;

    // Check if address ID starts with 'zipcode-' (indicates incomplete address)
    const isZipcodeAddress = address._id?.startsWith('zipcode-');

    // Check if addressLine1 contains placeholder values
    const hasPlaceholderAddress = address.addressLine1 === 'Delivery Area' ||
      address.addressLine1 === 'Delivery Area:';

    // Address is complete if it's not a zipcode address AND doesn't have placeholder
    return !isZipcodeAddress && !hasPlaceholderAddress;
  }, []);

  // Collect all validation errors when Place Order is clicked
  const collectAllValidationErrors = useCallback((): ErrorSummary[] => {
    const allErrors: ErrorSummary[] = [];

    // Check for delivery address
    if (!cart?.selectedAddress) {
      allErrors.push({
        field: 'Delivery Address',
        message: 'Please select a delivery address to complete your order'
      });
    } else if (!isAddressComplete(cart.selectedAddress)) {
      // Address exists but is incomplete (zipcode-derived or placeholder)
      allErrors.push({
        field: 'Delivery Address',
        message: 'Please provide your complete delivery address including street address to complete your order'
      });
    }

    // Check if cart can checkout
    if (cart && !cart.canCheckout) {
      allErrors.push({
        field: 'Cart Requirements',
        message: 'Your cart does not meet the minimum order requirements. Please check the delivery messages.'
      });
    }

    // Check form fields
    if (errors.name) {
      allErrors.push({ field: 'name', message: errors.name });
    }
    if (errors.email) {
      allErrors.push({ field: 'email', message: errors.email });
    }
    if (errors.phone) {
      allErrors.push({ field: 'phone', message: errors.phone });
    }

    return allErrors;
  }, [cart, errors, isAddressComplete]);

  // Scroll to first error and show detailed error summary
  const handleValidationError = useCallback(() => {
    const errorSummary = getErrorSummary();

    if (errorSummary.length > 0) {
      // Scroll to form container first
      if (formContainerRef.current) {
        formContainerRef.current.scrollIntoView({
          behavior: 'smooth',
          block: 'start'
        });
      }

      // Scroll to first error field using ContactInfoSection ref
      setTimeout(() => {
        if (contactInfoRef.current) {
          contactInfoRef.current.scrollToFirstError();
        }
      }, 300); // Small delay to ensure form is in view
    }
  }, [getErrorSummary]);

  // Auto-scroll to first error when validation errors change
  useEffect(() => {
    if (Object.keys(errors).length > 0) {
      handleValidationError();
    }
  }, [errors, handleValidationError]);

  // Check authentication and show login dialog if not authenticated
  useEffect(() => {
    // Use setTimeout to avoid synchronous setState in useEffect
    setTimeout(() => {
      if (!authLoading && !user) {
        openLoginDialog();
      }
    }, 0);
  }, [authLoading, user, openLoginDialog]);

  // Pre-fill form with user data
  useEffect(() => {
    // Use setTimeout to avoid synchronous setState in useEffect
    setTimeout(() => {
      if (user) {
        // fill only what is still empty: the profile can refresh while the customer is typing
        setName((current) => current || user.name || '');
        setEmail((current) => current || user.email || '');
        setPhone((current) => current || user.phone || '');
      }
    }, 0);
  }, [user]);
  // Contact details come from the address selected on the home page (falling back to the default
  // address), and are filled in once per selected address so what the customer types is not overwritten.
  const contactAddressIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (userAddresses.length === 0) return;

    const storedId =
      selectedAddressId ||
      (typeof window !== 'undefined' ? localStorage.getItem('selectedAddressId') : null);
    const address =
      (storedId ? userAddresses.find((addr) => addr._id?.toString() === storedId) : undefined) ||
      userAddresses.find((addr) => addr.isDefault) ||
      userAddresses[0];
    const addressId = address?._id?.toString();

    if (!address || !addressId || contactAddressIdRef.current === addressId) return;
    contactAddressIdRef.current = addressId;

    // the address's own contact, else what the profile knows (an address saved without a phone must not blank the phone)
    setName(address.name || user?.name || '');
    setEmail(address.email || user?.email || '');
    setPhone(address.phone || user?.phone || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userAddresses, selectedAddressId]);
  // Redirect if cart is empty (but not after order completion)
  useEffect(() => {
    // Don't redirect if order was just completed - user is being redirected to success page
    if (orderCompleted) {
      return;
    }

    // (also not when the cart was just emptied because ordering closed for its days: the notice stays on this page)
    if (!cartLoading && (!cart || cart.days.length === 0) && !closedNotice) {
      router.push('/cart');
    }
  }, [cart, cartLoading, router, orderCompleted, closedNotice]);

  // Fetch user addresses on mount
  useEffect(() => {
    const fetchUserAddresses = async () => {
      if (!user) return;

      setAddressesLoading(true);
      try {
        const response = await authenticatedFetch('/api/address');

        if (response.ok) {
          const data = await response.json();
          if (data.success) {
            setUserAddresses(data.data.items || []);
          }
        }
      } catch (error) {
        console.error('Error fetching user addresses:', error);
      } finally {
        setAddressesLoading(false);
      }
    };

    // Use setTimeout to avoid synchronous setState in useEffect
    setTimeout(fetchUserAddresses, 0);
  }, [user, authenticatedFetch]);

  useEffect(() => {
    if (userAddresses.length === 0 || cartLoading) return;

    const storedId =
      selectedAddressId ||
      (typeof window !== 'undefined' ? localStorage.getItem('selectedAddressId') : null);

    const addressToSelect =
      (storedId
        ? userAddresses.find((addr) => addr._id?.toString() === storedId)
        : undefined) ||
      userAddresses.find((addr) => addr.isDefault === true) ||
      userAddresses[0];

    if (!addressToSelect?._id) return;

    const targetId = addressToSelect._id.toString();
    const cartAddressId = cart?.selectedAddress?._id;

    if (targetId !== selectedAddressId || targetId !== cartAddressId) {
      void updateAddress(targetId).catch((err) => {
        console.error('Error syncing checkout delivery address:', err);
      });
    }
  }, [userAddresses, selectedAddressId, cart?.selectedAddress?._id, cartLoading, updateAddress]);


  // Address dialog handlers
  const handleOpenAddressDialog = () => {
    setShowAddressDialog(true);
  };

  const handleCloseAddressDialog = () => {
    setShowAddressDialog(false);
  };

  const handleAddressSelect = async (addressId: string) => {
    try {
      const selectedAddress = userAddresses.find(
        (addr) => addr._id?.toString() === addressId
      );

      if (selectedAddress) {
        setName(selectedAddress.name || user?.name || '');
        setEmail(selectedAddress.email || user?.email || '');
        setPhone(selectedAddress.phone || user?.phone || '');
      }
      await updateAddress(addressId);
      await refreshCart();
      setShowAddressDialog(false);
      setError('');
      // Clear validation errors when address is updated
      setShowValidationErrors(false);
      setValidationErrors([]);
    } catch (error) {
      console.error('Error updating address:', error);
      setError(error instanceof Error ? error.message : 'Failed to update address');
    }
  };

  // A saved address was changed in the selection dialog: if it is the one on this checkout, show the new details
  // (contact fields, delivery instructions and the address card) without leaving the page
  const handleAddressEdited = async (address: IAddress) => {
    const id = address._id?.toString();
    if (!id) return;
    const current = selectedAddressId || cart?.selectedAddress?._id;
    if (current !== id) return;
    setName(address.name || user?.name || '');
    setEmail(address.email || user?.email || '');
    setPhone(address.phone || user?.phone || '');
    instructionsAddressIdRef.current = id;
    setDeliveryInstructions(address.floor ?? '');
    try {
      await updateAddress(id);
      await refreshCart();
    } catch (error) {
      console.error('Error refreshing the edited address on the cart:', error);
    }
  };

  // Fetch user addresses to refresh after adding new address
  const handleAddressRefresh = async () => {
    if (!user) return;

    setAddressesLoading(true);
    try {
      const response = await authenticatedFetch('/api/address');

      if (response.ok) {
        const data = await response.json();
        if (data.success) {
          setUserAddresses(data.data.items || []);
        }
      }
    } catch (error) {
      console.error('Error fetching user addresses:', error);
    } finally {
      setAddressesLoading(false);
    }
  };

  // Handle phone validation errors from ContactInfoSection
  const handlePhoneError = (error: string | null) => {
    setErrors(prev => ({
      ...prev,
      phone: error || undefined,
    }));
  };

  // Clear validation errors when user starts fixing form fields
  const handleNameChange = (value: string) => {
    setName(value);
    if (showValidationErrors) {
      setShowValidationErrors(false);
      setValidationErrors([]);
    }
  };

  const handleEmailChange = (value: string) => {
    setEmail(value);
    if (showValidationErrors) {
      setShowValidationErrors(false);
      setValidationErrors([]);
    }
  };

  const handlePhoneChange = (value: string) => {
    setPhone(value);
    if (showValidationErrors) {
      setShowValidationErrors(false);
      setValidationErrors([]);
    }
  };

  // Form validation
  const validateForm = (): boolean => {
    const newErrors: typeof errors = {};

    if (!name.trim()) {
      newErrors.name = 'Name is required';
    }

    if (!email.trim()) {
      newErrors.email = 'Email is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      newErrors.email = 'Invalid email format';
    }

    if (!phone.trim()) {
      newErrors.phone = 'Phone number is required';
    } else if (!/^\d{10}$/.test(phone.replace(/[-()\s]/g, ''))) {
      newErrors.phone = 'Invalid phone number (10 digits required)';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // Poll order status to wait for webhook confirmation
  const pollOrderStatus = async (
    orderId: string,
    maxAttempts: number = 10
  ): Promise<void> => {
    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1000)); // Wait 1 second

      const response = await authenticatedFetch(`/api/orders/${orderId}`);

      if (response.ok) {
        const data = await response.json();
        if (data.success && data.data.status === 'confirmed') {
          return; // Order confirmed
        }
      }
    }

    // If we reach here, order is still pending (webhook might be delayed)
    // We'll let the user proceed anyway
    console.warn('Order confirmation polling timed out, proceeding anyway');
  };

  const handlePaymentSuccess = async (orderId: string) => {
    await pollOrderStatus(orderId);
    setOrderCompleted(true);
    await emptyCartEverywhere();
    await refreshCart();
    router.push(`/checkout/success?orderId=${orderId}`);
  };

  const handlePaymentError = (message: string) => {
    setError(message);
  };

  const loadCreditBalance = useCallback(async () => {
    try {
      const response = await authenticatedFetch('/api/account/store-credit');
      if (!response.ok) return;
      const data = await response.json();
      if (data?.success) setCreditBalance(Math.max(0, Number(data.data?.balance) || 0));
    } catch {
      // checkout works without store credit
    } finally {
      setCreditLoaded(true);
    }
  }, [authenticatedFetch]);

  useEffect(() => {
    if (checkoutUserId) void loadCreditBalance();
  }, [checkoutUserId, loadCreditBalance]);

  // What the credit pays for this total (the server decides for real; this is what is shown until it answers)
  const localCredit =
    useCredit && creditBalance > 0 && cart && !(cart.appliedCoupon?.discountAmount)
      ? planCreditForOrder({ subtotal: cart.subtotal, deliveryFee: cart.deliveryFee, tip: customTip !== null ? customTip : calculateTipAmount(cart.subtotal, tipPercentage), balanceCents: toCents(creditBalance) })
      : null;
  const creditApplied = useCredit && creditBalance > 0 ? (serverCredit ? serverCredit.applied : localCredit ? toDollars(localCredit.creditCents) : 0) : 0;
  // the Platform Fee and its tax follow only the part that goes through the card (once an order exists its own figures are shown)
  const creditedTotals =
    useCredit && creditBalance > 0 && creditApplied > 0
      ? pendingOrderId && serverCredit && serverCredit.platformFee !== undefined && serverCredit.tax !== undefined && serverCredit.total !== undefined
        ? { platformFee: serverCredit.platformFee, tax: serverCredit.tax, total: serverCredit.total }
        : localCredit
          ? { platformFee: localCredit.platformFee, tax: localCredit.tax, total: localCredit.total }
          : null
      : null;
  const coveredByCredit = useCredit && creditBalance > 0 && (serverCredit ? serverCredit.covered : Boolean(localCredit && localCredit.cardCents === 0 && localCredit.creditCents > 0));
  // once an order is started its credit is fixed
  const creditLocked = Boolean(pendingOrderId);

  // a signed-in customer's card session is only created once their store credit balance is known
  const creditReady = !authLoading && (!checkoutUserId || creditLoaded);

  const canLoadPaymentIntent = useCallback((): boolean => {
    if (!cart?.canCheckout || cart.days.length === 0) return false;
    if (!creditReady) return false;
    return paymentMethod === 'Credit Card';
  }, [cart, paymentMethod, creditReady]);

  /**
   * The server refused the checkout because ordering has closed for some of the items in the cart (flat items and
   * day-wise items close at different times, so a day can be partly closed). Stay on this page: remove just the items
   * that closed, say so in a red banner at the top, and let the customer carry on with the rest. Returns true when the
   * response was this kind of refusal (so nothing else should react).
   */
  const handleClosedDays = useCallback(
    async (status: number, data: { code?: string; error?: string; closedItems?: unknown; outOfStock?: unknown } | null): Promise<boolean> => {
      // an item sold out while the customer was here: same treatment, with its own wording
      if (status === 409 && data?.code === 'OUT_OF_STOCK') {
        const short = parseOutOfStock(data.outOfStock);
        if (short.length > 0) {
          localCart.removeSoldOutLines(short.map((i) => i.foodItemId));
          setClosedNotice(outOfStockNotice(short));
          setError('');
          await refreshCart();
          if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
          return true;
        }
      }
      if (status !== 409 || data?.code !== 'ORDER_CUTOFF_CLOSED') return false;
      const closed = parseClosedItems(data.closedItems);
      const { removed, linesLeft } = localCart.removeClosedLines(closed);
      trackCutoffRemoval(removed);
      setClosedNotice(closedItemsNotice(data.error ?? '', removed, linesLeft, closed));
      setError('');
      await refreshCart();
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    },
    [refreshCart]
  );

  const initializePaymentIntent = useCallback(async (confirmationTokenId?: string): Promise<false | { feeRegion: 'us' | 'intl' }> => {
    if (!cart || cart.days.length === 0) {
      return false;
    }

    if (paymentMethod !== 'Credit Card') {
      return false;
    }

    setIsInitializingPayment(true);

    // another request is already making this checkout's payment: wait for it, then update that payment
    if (!paymentIntentIdRef.current && intentCreateRef.current) {
      await intentCreateRef.current;
    }
    const sendIntentId = paymentIntentIdRef.current ?? undefined;
    let creationDone: (() => void) | null = null;
    if (!sendIntentId) {
      const creation = new Promise<void>((resolve) => {
        creationDone = resolve;
      });
      intentCreateRef.current = creation;
    }

    try {
      const response = await authenticatedFetch('/api/checkout/payment-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cart,
          tipPercentage,
          tipAmount: customTip ?? undefined,
          currency: 'usd',
          paymentIntentId: sendIntentId,
          useStoreCredit: useCredit && creditBalance > 0,
          orderId: pendingOrderId ?? undefined,
          confirmationTokenId,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        if (await handleClosedDays(response.status, data)) return false;
        setError(data.error || 'Failed to load payment options');
        reportPaymentError({
          stage: 'create_payment_intent',
          message: data.error || `Failed to load payment options (HTTP ${response.status})`,
          paymentIntentId: paymentIntentId,
        });
        return false;
      }

      const { clientSecret, paymentIntentId: intentId } = data.data;
      setServerCredit({
        applied: Number(data.data.creditApplied) || 0,
        covered: data.data.coveredByCredit === true,
        platformFee: typeof data.data.platformFee === 'number' ? data.data.platformFee : undefined,
        tax: typeof data.data.tax === 'number' ? data.data.tax : undefined,
        total: typeof data.data.total === 'number' ? data.data.total : undefined,
      });
      const feeRegion: 'us' | 'intl' = data.data.feeRegion === 'intl' ? 'intl' : 'us';
      setForeignTotals(
        feeRegion === 'intl' && typeof data.data.platformFee === 'number' && typeof data.data.tax === 'number' && typeof data.data.total === 'number'
          ? { platformFee: data.data.platformFee, tax: data.data.tax, total: data.data.total }
          : null
      );

      if (data.data.coveredByCredit === true) {
        // the store credit pays for everything: no card form
        rememberPaymentIntentId(null);
        setPaymentClientSecret(null);
        return { feeRegion };
      }

      if (!clientSecret || !intentId) {
        setError('Missing payment session from server');
        return false;
      }

      rememberPaymentIntentId(intentId);
      setPaymentClientSecret(clientSecret);
      setPaymentAmountVersion((v) => v + 1);
      return { feeRegion };
    } catch (err) {
      console.error('Payment intent error:', err);
      setError(err instanceof Error ? err.message : 'Failed to load payment options.');
      reportPaymentError({
        stage: 'create_payment_intent',
        message: err instanceof Error ? err.message : 'Failed to load payment options.',
        paymentIntentId: paymentIntentId,
      });
      return false;
    } finally {
      setIsInitializingPayment(false);
      if (creationDone) {
        (creationDone as () => void)();
        intentCreateRef.current = null;
      }
    }
  }, [
    authenticatedFetch,
    cart,
    handleClosedDays,
    paymentIntentId,
    rememberPaymentIntentId,
    paymentMethod,
    pendingOrderId,
    tipPercentage,
    customTip,
    useCredit,
    creditBalance,
  ]);

  const createPendingOrder = useCallback(async (confirmationTokenId?: string): Promise<string | null> => {
    if (!cart || cart.days.length === 0) {
      setError('Your cart is empty');
      return null;
    }

    setIsInitializingPayment(true);

    try {
      const orderRequest = {
        cart,
        customerInfo: { name, email, phone },
        tipPercentage,
        tipAmount: customTip ?? undefined,
        paymentMethod,
        currency: 'usd',
        paymentIntentId: paymentIntentId ?? undefined,
        deliveryInstructions: cleanInstructionsText(deliveryInstructions),
        // only ever sent when the customer ticked the box themselves (an existing agreement is never changed here)
        smsOptIn: smsChecked ? true : undefined,
        useStoreCredit: useCredit && creditBalance > 0,
        confirmationTokenId: confirmationTokenId ?? undefined,
      };
      sentInstructionsRef.current = cleanInstructionsText(deliveryInstructions);

      const response = await authenticatedFetch('/api/orders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(orderRequest),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        // ordering closed for a day in the cart: stay here, remove it, show the banner (not a payment error)
        if (await handleClosedDays(response.status, data)) return null;
        // the credit changed since the page loaded (used in another checkout, say): show the new balance, stay here
        if (response.status === 409 && data?.code === 'CREDIT_CHANGED') {
          setError(data.error || 'Your store credit changed. Please check the total and try again.');
          setServerCredit(null);
          await loadCreditBalance();
          return null;
        }
        // the same checkout was already paid (e.g. in another tab): show that order, not a failure
        if (response.status === 409 && data?.code === 'PAYMENT_ALREADY_MADE') {
          router.push(data.paidOrderId ? `/checkout/success?orderId=${encodeURIComponent(data.paidOrderId)}` : '/account/orders');
          return null;
        }
        // another tab is paying with this checkout right now: stay here, nothing is charged twice
        if (response.status === 409 && data?.code === 'PAYMENT_IN_USE') {
          setError('This order is being paid in another window. Please check My Orders before trying again.');
          return null;
        }
        const errorMessage = data.error || 'Failed to create order';
        reportPaymentError({
          stage: 'create_order',
          message: errorMessage,
          paymentIntentId: paymentIntentId,
        });
        router.push(`/checkout/failure?error=${encodeURIComponent(errorMessage)}`);
        return null;
      }

      const { orderId, clientSecret } = data.data;

      // the store credit paid for the whole order: it is already placed and paid, nothing to confirm with the card
      if (data.data.paidWithCredit === true && orderId) {
        paidWithCreditRef.current = true;
        setPendingOrderId(orderId);
        return orderId;
      }

      if (!clientSecret || !orderId) {
        router.push(
          `/checkout/failure?error=${encodeURIComponent('Missing payment session from server')}`
        );
        return null;
      }

      setPendingOrderId(orderId);
      setPaymentClientSecret(clientSecret);
      return orderId;
    } catch (err) {
      console.error('Order creation error:', err);
      setError(err instanceof Error ? err.message : 'Failed to create order. Please try again.');
      reportPaymentError({
        stage: 'create_order',
        message: err instanceof Error ? err.message : 'Failed to create order. Please try again.',
        paymentIntentId: paymentIntentId,
      });
      return null;
    } finally {
      setIsInitializingPayment(false);
    }
  }, [
    authenticatedFetch,
    cart,
    deliveryInstructions,
    smsChecked,
    email,
    handleClosedDays,
    name,
    paymentIntentId,
    paymentMethod,
    phone,
    router,
    tipPercentage,
    customTip,
    useCredit,
    creditBalance,
    loadCreditBalance,
  ]);

  // Delivery instructions start from the ones saved on the selected address, once per address (what the customer types is kept)
  useEffect(() => {
    const id = cart?.selectedAddress?._id ?? null;
    if (!id || instructionsAddressIdRef.current === id) return;
    instructionsAddressIdRef.current = id;
    setDeliveryInstructions(cart?.selectedAddress?.floor ?? '');
  }, [cart?.selectedAddress?._id, cart?.selectedAddress?.floor]);

  // Load Stripe payment options as soon as the cart is checkout-ready
  useEffect(() => {
    if (!canLoadPaymentIntent()) {
      setPaymentClientSecret(null);
      rememberPaymentIntentId(null);
      setPendingOrderId(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        if (cancelled || paymentClientSecret || serverCredit?.covered) return;
        await initializePaymentIntent();
      })();
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [canLoadPaymentIntent, initializePaymentIntent, paymentClientSecret, serverCredit?.covered]);

  // Refresh payment intent when tip or cart total changes
  const paymentAmountKey = `${tipPercentage}-${customTip ?? ''}-${cart?.subtotal}-${cart?.platformFee}-${cart?.deliveryFee}-${cart?.tax}-${cart?.appliedCoupon?.discountAmount ?? 0}-${useCredit ? creditBalance : 0}`;
  const paymentAmountKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!canLoadPaymentIntent() || (!paymentClientSecret && !serverCredit?.covered)) return;

    if (paymentAmountKeyRef.current === null) {
      paymentAmountKeyRef.current = paymentAmountKey;
      return;
    }

    if (paymentAmountKeyRef.current === paymentAmountKey) return;

    paymentAmountKeyRef.current = paymentAmountKey;

    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        if (cancelled) return;
        await initializePaymentIntent();
      })();
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    canLoadPaymentIntent,
    initializePaymentIntent,
    paymentAmountKey,
    paymentClientSecret,
    serverCredit?.covered,
  ]);

  // Turning the credit on or off: the server works out the new amounts (until it answers, the page shows its own sum)
  const handleUseCreditChange = (value: boolean) => {
    setUseCredit(value);
    setServerCredit(null);
  };

  // a fast double tap / double click on Pay must not place the order twice: the second press is ignored while the first runs
  const placingOrderRef = useRef(false);
  const handlePlaceOrder = async (): Promise<void> => {
    if (placingOrderRef.current) return;
    placingOrderRef.current = true;
    try {
      await placeOrderOnce();
    } finally {
      placingOrderRef.current = false;
    }
  };

  const placeOrderOnce = async (): Promise<void> => {
    setError('');
    setShowValidationErrors(false);
    setValidationErrors([]);

    if (!validateForm()) {
      const allErrors = collectAllValidationErrors();
      setValidationErrors(allErrors);
      setShowValidationErrors(true);
      setTimeout(() => {
        formContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
      handleValidationError();
      throw new Error('Form validation failed');
    }

    const allErrors = collectAllValidationErrors();
    if (allErrors.length > 0) {
      setValidationErrors(allErrors);
      setShowValidationErrors(true);

      if (
        allErrors.some(
          (e) =>
            e.field === 'Delivery Address' &&
            e.message.includes('complete delivery address')
        )
      ) {
        setShowAddressDialog(true);
      }

      setTimeout(() => {
        formContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
      throw new Error('Validation failed');
    }

    if (!cart || cart.days.length === 0) {
      setError('Your cart is empty');
      throw new Error('Cart is empty');
    }

    if (paymentMethod !== 'Credit Card') {
      setError('This payment flow supports card and digital wallets only.');
      throw new Error('Unsupported payment method');
    }

    // Apple Pay only opens when the payment form is submitted straight away in the tap: do this BEFORE any network call
    // (creating the order, checking the days). Cards do not care, which is why only Apple Pay failed with 'Unable to show Apple Pay'.
    // (Store credit paying for everything: there is no card form.)
    paidWithCreditRef.current = false;
    let formSubmitted = false;
    if (!coveredByCredit && paymentClientSecret && paymentFormRef.current) {
      formSubmitted = await paymentFormRef.current.submitForm();
      if (!formSubmitted) throw new Error('Payment details need attention');
    }

    // Which card is it? Stripe tells us the card's country without charging it. A card issued outside the US costs us more at Stripe, so it
    // pays the international Platform Fee: the server works out the new total, the page shows it, and the customer presses Pay again.
    let confirmationTokenId: string | undefined;
    if (formSubmitted && paymentFormRef.current) {
      const tokenId = await paymentFormRef.current.createToken();
      if (!tokenId) throw new Error('Payment details need attention');
      confirmationTokenId = tokenId;
      const sawForeignTotal = foreignTotalsRef.current !== null;
      const checked = await initializePaymentIntent(tokenId);
      if (!checked) throw new Error('Payment session not ready');
      if (checked.feeRegion === 'intl' && !sawForeignTotal) {
        setForeignNotice(true);
        throw new Error('Card fee changed');
      }
    }

    let orderIdForPayment = pendingOrderId;

    if (!paymentClientSecret && !coveredByCredit) {
      const ready = await initializePaymentIntent();
      if (!ready) throw new Error('Payment session not ready');
      await new Promise((resolve) => setTimeout(resolve, 300));
    }

    if (!orderIdForPayment) {
      orderIdForPayment = await createPendingOrder(confirmationTokenId);
      if (!orderIdForPayment) throw new Error('Order not created');
    }

    // paid in full with store credit: the order is already placed
    if (paidWithCreditRef.current) {
      await handlePaymentSuccess(orderIdForPayment);
      return;
    }

    if (!paymentFormRef.current) {
      setError('Payment form is still loading. Please wait a moment and try again.');
      throw new Error('Payment form not ready');
    }

    // a payment retry reuses the same order: send instructions that were edited after it was created
    const instructionsNow = cleanInstructionsText(deliveryInstructions);
    if (sentInstructionsRef.current !== null && instructionsNow !== sentInstructionsRef.current) {
      try {
        const patched = await authenticatedFetch(`/api/orders/${orderIdForPayment}/delivery-instructions`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deliveryInstructions: instructionsNow, addressId: cart?.selectedAddress?._id }),
        });
        if (patched.ok) sentInstructionsRef.current = instructionsNow;
      } catch (patchError) {
        console.warn('Could not update the delivery instructions of the order', patchError);
      }
    }

    await paymentFormRef.current.confirmPayment(orderIdForPayment, { alreadySubmitted: formSubmitted, confirmationTokenId });
  };

  if (closedNotice && (!cart || cart.days.length === 0)) {
    return (
      <Box sx={{ bgcolor: '#FFFFFF', minHeight: '60vh', py: 4 }}>
        <Container maxWidth="sm">
          <Alert severity="error" sx={{ mb: 3, whiteSpace: 'pre-line' }} onClose={() => setClosedNotice(null)} role="alert">
            {closedNotice}
          </Alert>
          <Button variant="contained" onClick={() => router.push('/')} sx={{ bgcolor: '#1F1712', '&:hover': { bgcolor: '#8A6420' }, textTransform: 'none' }}>
            Back to the menu
          </Button>
        </Container>
      </Box>
    );
  }

  if (cartLoading || authLoading) {
    return (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: '60vh',
        }}
      >
        <CircularProgress sx={{ color: '#8A6420' }} />
      </Box>
    );
  }

  if (!cart || cart.days.length === 0) {
    return (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: '60vh',
        }}
      >
        <CircularProgress sx={{ color: '#8A6420' }} />
      </Box>
    ); // Will redirect
  }

  return (
    <Box sx={{ bgcolor: '#FFFFFF', minHeight: '100vh', py: 4 }}>
      <Container maxWidth="lg">
        {/* Header */}
        <Box sx={{ mb: 4 }}>
          <Typography variant="h4" sx={{ fontWeight: 700, mb: 1 }}>
            Checkout
          </Typography>
        </Box>

        {/* Ordering closed for days in the cart: they were removed, say so at the top */}
        {closedNotice && (
          <Alert severity="error" sx={{ mb: 3, whiteSpace: 'pre-line' }} onClose={() => setClosedNotice(null)} role="alert">
            {closedNotice}
          </Alert>
        )}

        {/* Error Alert */}
        {error && (
          <Alert severity="error" sx={{ mb: 3 }} onClose={() => setError('')}>
            {error}
          </Alert>
        )}

        {/* Validation Error Summary Banner - shown when Place Order is clicked */}
        {showValidationErrors && validationErrors.length > 0 && (
          <Alert
            severity="error"
            sx={{ mb: 3 }}
            onClose={() => {
              setShowValidationErrors(false);
              setValidationErrors([]);
            }}
          >
            <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
              Please fix the following issues before placing your order:
            </Typography>
            <Box component="ul" sx={{ pl: 2, m: 0 }}>
              {validationErrors.map((error: ErrorSummary, index: number) => (
                <Box component="li" key={index} sx={{ mb: 0.5 }}>
                  <Typography variant="body2">
                    <Box component="span" sx={{ fontWeight: 600 }}>
                      {error.field.charAt(0).toUpperCase() + error.field.slice(1)}:
                    </Box>{' '}
                    {error.message}
                  </Typography>
                </Box>
              ))}
            </Box>
          </Alert>
        )}

        {/* Checkout — single page with inline payment details */}
        <Box ref={formContainerRef}>
          <CheckoutFormContent
            cart={cart}
            name={name}
            email={email}
            phone={phone}
            deliveryInstructions={deliveryInstructions}
            onDeliveryInstructionsChange={setDeliveryInstructions}
            paymentMethod={paymentMethod}
            tipPercentage={tipPercentage}
            customTip={customTip}
            errors={errors}
            userAddresses={userAddresses}
            addressesLoading={addressesLoading}
            showAddressDialog={showAddressDialog}
            onNameChange={handleNameChange}
            onEmailChange={handleEmailChange}
            onPhoneChange={handlePhoneChange}
            onPhoneError={handlePhoneError}
            smsOptIn={smsChecked}
            onSmsChange={smsAlreadyOn ? undefined : handleSmsChange}
            onPaymentMethodChange={setPaymentMethod}
            onTipChange={(percentage) => {
              setTipPercentage(percentage);
              setCustomTip(null);
            }}
            onCustomTipChange={setCustomTip}
            onPlaceOrder={handlePlaceOrder}
            onOpenAddressDialog={handleOpenAddressDialog}
            onAddressSelect={handleAddressSelect}
            onCloseAddressDialog={handleCloseAddressDialog}
            contactInfoRef={contactInfoRef}
            isAuthenticated={!!user}
            onLoginClick={openLoginDialog}
            onSignupClick={openSignupDialog}
            zipcodeConfig={zipcodeConfig}
            paymentClientSecret={paymentClientSecret}
            pendingOrderId={pendingOrderId}
            isInitializingPayment={isInitializingPayment}
            paymentFormRef={paymentFormRef}
            onPaymentSuccess={handlePaymentSuccess}
            onPaymentError={handlePaymentError}
            isPaymentSubmitting={isPaymentSubmitting}
            onPaymentSubmittingChange={handlePaymentSubmittingChange}
            cardDetailsComplete={cardDetailsComplete}
             onCardDetailsChange={setCardDetailsComplete}
            paymentAmountVersion={paymentAmountVersion}
            creditBalance={creditBalance}
            useCredit={useCredit}
            onUseCreditChange={handleUseCreditChange}
            creditApplied={creditApplied}
            coveredByCredit={coveredByCredit}
            creditLocked={creditLocked}
            creditedTotals={foreignTotals ?? creditedTotals}
          />
        </Box>
      </Container>

      {/* A card issued outside the US: show the new total and charge nothing until the customer presses Pay again */}
      <Dialog open={foreignNotice && foreignTotals !== null} onClose={() => setForeignNotice(false)} maxWidth="xs" fullWidth>
        <DialogContent sx={{ pb: 1 }}>
          <Typography sx={{ fontWeight: 700, fontSize: 18, mb: 1 }}>Card issued outside the US</Typography>
          <Typography sx={{ color: 'text.secondary' }}>
            These cards have a higher processing fee. New total: <strong>${Math.max(0, (foreignTotals?.total ?? 0) - creditApplied).toFixed(2)}</strong>
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1, flexWrap: 'wrap' }}>
          <Button onClick={() => setForeignNotice(false)} sx={{ textTransform: 'none', color: '#1F1712' }}>
            Use another card
          </Button>
          <Button
            variant="contained"
            onClick={() => {
              setForeignNotice(false);
              void handlePlaceOrder().catch(() => undefined);
            }}
            sx={{ textTransform: 'none', bgcolor: '#1F1712', color: '#F6D58E', fontWeight: 600, '&:hover': { bgcolor: '#8A6420' } }}
          >
            Pay ${Math.max(0, (foreignTotals?.total ?? 0) - creditApplied).toFixed(2)}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Address Selection Dialog */}
      <AddressSelectionDialog
        open={showAddressDialog}
        onClose={handleCloseAddressDialog}
        addresses={userAddresses}
        selectedAddressId={selectedAddressId}
        onConfirm={handleAddressSelect}
        isLoading={addressesLoading}
        authenticatedFetch={authenticatedFetch}
        userProfile={user ? {
          name: user.name,
          email: user.email,
          phone: user.phone,
        } : undefined}
        onAddressRefresh={handleAddressRefresh}
        onAddressEdited={handleAddressEdited}
      />
    </Box>
  );
}
