'use client';

import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  Box,
  Typography,
  IconButton,
  Button,
  TextField,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { forwardRef } from 'react';
import type { ReactElement, Ref } from 'react';
import Slide from '@mui/material/Slide';
import type { TransitionProps } from '@mui/material/transitions';
import Image from 'next/image';
import { FoodItem } from '@/types/food';
import { DayType, SpiceLevel } from '@/types/cart';
import { CartCustomizations } from '@/types/localCart';
import { INSTRUCTIONS_MAX, cleanItemInstructions } from '@/lib/itemInstructions';
import VegIndicator from '@/components/common/VegIndicator';
import * as localCart from '@/lib/localStorageCart';
import { generateAvailableDatesFromAPI, DayOption } from '@/lib/dayAvailabilityClient';
import { IconX, IconMinus, IconPlus, IconRecycle, IconCheck } from '@tabler/icons-react';
import type { LocalCartItem } from '@/types/localCart';
import { useHeader } from '@/contexts/HeaderContext';
import { AllergenContains } from '@/components/common/AllergenRow';
import { cleanAllergens } from '@/lib/allergens';
import PortionSelector from './PortionSelector';
import SpiceLevelSelector from './SpiceLevelSelector';
import ComboSectionComponent from './ComboSectionComponent';
import ItemImageGallery from './ItemImageGallery';
import { comboNeedsOverallSpice, getSectionSpice, optionsMissingSpice, pickedSpiceOptions, pruneComboSpice, sectionsMissingSpice, withOptionSpice, withSectionSpice } from '@/lib/comboSpice';
import { trackViewItem } from '@/lib/analytics';
import { useNotifications, showErrorNotification } from '@/components/common/NotificationSystem';

// Define types for the category display structure (matching main page)
interface CategoryDisplay {
  _id: string;
  name: string;
  description: string;
  url: string;
  listingType: 'flat' | 'day-wise';
  foodItems: FoodItem[];
  dayWiseItems: { [dayName: string]: FoodItem[] } | null;
  dayGroups: Array<{
    day?: string;
    displayName: string;
    foodItems: FoodItem[];
    date?: string;
  }>;
  subCategories?: CategoryDisplay[];
}

function flattenCategoriesWithSubsForDialog(categories: CategoryDisplay[]): CategoryDisplay[] {
  const out: CategoryDisplay[] = [];
  for (const c of categories) {
    out.push(c);
    for (const s of c.subCategories ?? []) {
      out.push(s);
    }
  }
  return out;
}

interface FoodDetailsDialogProps {
  open: boolean;
  onClose: () => void;
  foodItem: FoodItem | null;
  currentQuantity?: number;
  selectedDay?: DayType | string;
  selectedDate?: string;
  onAddToCart?: (item: FoodItem, quantity: number, customizations: CartCustomizations, day: DayType | string, date: string) => void;
  onOpenDaySelection?: (customizations: CartCustomizations) => void;
  refreshCart?: () => void;
  foodItemsByCategory?: CategoryDisplay[];
  dayGroup?: any; // Add dayGroup to receive the correct day context from the parent
  availableDates?: DayOption[];
  /** cart "Edit": change this line's options in place (same quantity and day) */
  editLine?: { day: DayType; line: LocalCartItem };
}

/** the sheet rises from the bottom on phones */
const SheetSlide = forwardRef(function SheetSlide(props: TransitionProps & { children: ReactElement }, ref: Ref<unknown>) {
  return <Slide direction="up" ref={ref} easing={{ enter: 'cubic-bezier(0.32, 0.72, 0, 1)', exit: 'cubic-bezier(0.32, 0.72, 0, 1)' }} {...props} />;
});

export default function FoodDetailsDialog({
  open,
  onClose,
  foodItem,
  currentQuantity = 0,
  selectedDay = '',
  selectedDate = '',
  onAddToCart,
  onOpenDaySelection,
  refreshCart,
  foodItemsByCategory = [],
  dayGroup,
  availableDates = [],
  editLine,
}: FoodDetailsDialogProps) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const { showNotification } = useNotifications();
  const { ecoPreselect } = useHeader();

  const [quantity, setQuantity] = useState(currentQuantity);
  const [selectedPortion, setSelectedPortion] = useState(0);
  const [selectedSpiceLevel, setSelectedSpiceLevel] = useState('');
  const [useEcoContainer, setUseEcoContainer] = useState(false);
  const [instructions, setInstructions] = useState('');

  const [comboSelections, setComboSelections] = useState<Record<string, string[]>>({});

  // Sync quantity with cart when dialog opens or currentQuantity changes
  useEffect(() => {
    if (quantity !== currentQuantity) {
      // Use setTimeout to avoid synchronous setState in useEffect
      setTimeout(() => {
        setQuantity(currentQuantity);
      }, 0);
    }
  }, [currentQuantity, foodItem?._id, quantity]);

  // Google Analytics: the item was looked at
  useEffect(() => {
    if (open && foodItem) trackViewItem(foodItem);
  }, [open, foodItem?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  // When dialog opens: load customizations from cart for existing line items, or reset for new adds
  useEffect(() => {
    if (!open || !foodItem) return;

    if (editLine) {
      const l = editLine.line;
      setComboSelections(l.comboSelections ?? {});
      setSelectedSpiceLevel(foodItem.hasSpiceLevel && l.selectedSpiceLevel ? String(l.selectedSpiceLevel) : '');
      setUseEcoContainer(Boolean(l.isEcoFriendlyContainer));
      const idx = l.selectedPortion && foodItem.portions?.length ? foodItem.portions.indexOf(l.selectedPortion) : 0;
      setSelectedPortion(idx >= 0 ? idx : 0);
      setInstructions(l.notes ?? '');
      return;
    }

    if (currentQuantity > 0 && dayGroup) {
      const dayName = dayGroup.day as DayType;
      const cartItem = localCart.getFirstLineForFoodOnDay(dayName, foodItem._id);

      if (cartItem) {
        if (cartItem.comboSelections) {
          setComboSelections(cartItem.comboSelections);
        }
        if (foodItem.hasSpiceLevel) {
          setSelectedSpiceLevel(cartItem.selectedSpiceLevel ? String(cartItem.selectedSpiceLevel) : '');
        } else {
          setSelectedSpiceLevel('');
        }
        if (typeof cartItem.isEcoFriendlyContainer === 'boolean') {
          setUseEcoContainer(cartItem.isEcoFriendlyContainer);
        }
        if (cartItem.selectedPortion && foodItem.portions?.length) {
          const idx = foodItem.portions.indexOf(cartItem.selectedPortion);
          setSelectedPortion(idx >= 0 ? idx : 0);
        } else {
          setSelectedPortion(0);
        }
        return;
      }
    }

    setSelectedPortion(0);
    setSelectedSpiceLevel('');
    setUseEcoContainer(ecoPreselect && Boolean(foodItem.isEcoFriendlyContainer));
    // one instruction per item per day: when the item is already in the cart for this day, show what was written
    const earlier = dayGroup?.day ? localCart.getLinesForFoodOnDay(dayGroup.day as DayType, foodItem._id).find((line) => line.notes)?.notes : undefined;
    setInstructions(earlier ?? '');
  }, [open, foodItem, currentQuantity, dayGroup, ecoPreselect, editLine]);

  // Re-initialize combo selections when foodItem changes (for new items)
  useEffect(() => {
    if (foodItem && currentQuantity === 0) {
      console.log('[FoodDetailsDialog] Initializing combo defaults for new item:', foodItem.name);
      // This is a new item, reset combo selections to initial defaults
      const defaults: Record<string, string[]> = {};
      if (foodItem.sections && Array.isArray(foodItem.sections)) {
        foodItem.sections.forEach((section) => {
          // Defensive check for section validity
          if (section && section._id && section.selectedItems && Array.isArray(section.selectedItems)) {
            // Count items with isDefault=true
            const defaultItems = section.selectedItems.filter(item => item.isDefault);
            console.log(`[FoodDetailsDialog] Section "${section.title}": Found ${defaultItems.length} default items out of ${section.selectedItems.length}`);

            // Determine if this section uses checkboxes (multi-select) or radio buttons (single-select)
            const useCheckboxes = !section.isRequired || (section.maxSelection !== undefined && section.maxSelection > 1);

            if (useCheckboxes) {
              // Multi-select: use array
              if (defaultItems.length > 0) {
                defaults[section._id] = defaultItems.map(item => item._id);
                console.log(`[FoodDetailsDialog] Selected ${defaultItems.length} default items:`, defaultItems.map(i => `${i.item.name} (${i._id})`));
              } else if (section.isRequired && section.minSelection && section.minSelection > 0) {
                // Required multi-select: select minimum number of items
                defaults[section._id] = section.selectedItems.slice(0, section.minSelection).map(item => item._id);
                console.log(`[FoodDetailsDialog] No defaults, selected first ${section.minSelection} items (required multi-select)`);
              } else {
                // Optional multi-select: start with empty array
                defaults[section._id] = [];
                console.log(`[FoodDetailsDialog] No defaults, starting empty (optional multi-select)`);
              }
            } else {
              // Single-select: use array with single element
              if (defaultItems.length === 1 && defaultItems[0]._id) {
                // Exactly one default: select it
                defaults[section._id] = [defaultItems[0]._id];
                console.log(`[FoodDetailsDialog] Selected single default: ${defaultItems[0].item.name} (${defaultItems[0]._id})`);
              } else if (defaultItems.length > 1) {
                // Multiple defaults: select the first one
                if (defaultItems[0]._id) {
                  defaults[section._id] = [defaultItems[0]._id];
                  console.log(`[FoodDetailsDialog] Multiple defaults found, selected first: ${defaultItems[0].item.name} (${defaultItems[0]._id})`);
                }
              } else if (section.selectedItems.length === 1 && section.selectedItems[0]._id) {
                // No defaults: auto-select single item section
                defaults[section._id] = [section.selectedItems[0]._id];
                console.log(`[FoodDetailsDialog] No defaults, auto-selected single item: ${section.selectedItems[0].item.name} (${section.selectedItems[0]._id})`);
              } else if (section.selectedItems.length > 0 && section.selectedItems[0]._id) {
                // No defaults and multiple items: select the first item
                defaults[section._id] = [section.selectedItems[0]._id];
                console.log(`[FoodDetailsDialog] No defaults, selected first item: ${section.selectedItems[0].item.name} (${section.selectedItems[0]._id})`);
              }
            }
          }
        });
      }
      console.log('[FoodDetailsDialog] Final combo selections initialized:', defaults);
      setComboSelections(defaults);
    }
  }, [foodItem, currentQuantity]);

  // Helper function to find which category a food item belongs to and its listing type
  const getCategoryForItem = (foodItemId: string): { category: CategoryDisplay | null; dayGroup?: any } => {
    if (!foodItemsByCategory || foodItemsByCategory.length === 0) {
      return { category: null };
    }

    for (const category of flattenCategoriesWithSubsForDialog(foodItemsByCategory)) {
      if (category.listingType === 'flat') {
        // For flat categories, check if the item is in the foodItems array
        const item = category.foodItems.find(item => item._id === foodItemId);
        if (item) {
          return { category };
        }
      } else if (category.listingType === 'day-wise') {
        // For day-wise categories, check each day group
        for (const dayGroup of category.dayGroups) {
          const item = dayGroup.foodItems.find(item => item._id === foodItemId);
          if (item) {
            return { category, dayGroup };
          }
        }
      }
    }
    return { category: null };
  };

  const handleComboSelection = (sectionId: string, itemIds: string | string[]) => {
    // Defensive checks for invalid inputs
    if (!sectionId) {
      console.warn('[FoodDetailsDialog] Invalid combo selection:', { sectionId, itemIds });
      return;
    }

    setComboSelections(prev => {
      // Ensure prev state is valid
      const currentSelections = prev || {};
      // Always ensure itemIds is an array
      const normalizedItemIds = Array.isArray(itemIds) ? itemIds : [itemIds];
      return {
        ...currentSelections,
        [sectionId]: normalizedItemIds,
      };
    });
  };

  const handleQuantityChange = (newQuantity: number) => {
    if (!foodItem) return;

    if (newQuantity > 0 && ((comboNeedsOverallSpice(foodItem) && !selectedSpiceLevel.trim()) || sectionsMissingSpice(foodItem, comboSelections).length > 0 || optionsMissingSpice(foodItem, comboSelections).length > 0)) {
      showErrorNotification(
        showNotification,
        'Please select a spice level before updating the cart.',
        'Spice level required'
      );
      return;
    }

    setQuantity(newQuantity);

    // If we have a dayGroup context, check if item exists for that specific day
    if (dayGroup) {
      const dayName = dayGroup.day as DayType;
      const existingLine = localCart.getFirstLineForFoodOnDay(dayName, foodItem._id);

      if (existingLine && newQuantity > 0) {
        localCart.updateQuantity(dayName, existingLine.lineId, newQuantity);
        refreshCart?.();

        const action = newQuantity > currentQuantity ? 'increased' : 'decreased';
      } else if (newQuantity === 0 && existingLine) {
        localCart.removeItem(dayName, existingLine.lineId);
        refreshCart?.();

      } else if (!existingLine && newQuantity > 0) {
        // Item doesn't exist in cart for this day, but user wants to add it
        // This can happen when user clicks "+" on an item that exists for another day
        const customizations: CartCustomizations = {
          selectedPortion: foodItem.portions?.[selectedPortion] || '',
          selectedPortionPrice: foodItem.portions?.[selectedPortion] ? foodItem.portionPrices?.[selectedPortion] : undefined,
          selectedSpiceLevel: selectedSpiceLevel as SpiceLevel,
          isEcoFriendlyContainer: useEcoContainer,
          ecoContainerCharge: useEcoContainer ? foodItem.ecoContainerCharge : undefined,
          comboSelections,
        };

        // Add item directly to cart for this day (not via onAddToCart callback to avoid re-fetching dates)
        localCart.addItem(dayName, dayGroup.date, foodItem, newQuantity, customizations);
        refreshCart?.();

      }
      // If newQuantity === 0 and item doesn't exist, do nothing (already at 0)
    } else {
      // Fallback to old behavior for flat categories (no dayGroup)
      const existingDays = localCart.findDaysWithItem(foodItem._id);

      if (existingDays.length > 0 && newQuantity > 0) {
        const firstDay = existingDays[0];
        const line = localCart.getFirstLineForFoodOnDay(firstDay.day, foodItem._id);
        if (line) {
          localCart.updateQuantity(firstDay.day, line.lineId, newQuantity);
          refreshCart?.();
        } else {
          const customizations: CartCustomizations = {
            selectedPortion: foodItem.portions?.[selectedPortion] || '',
            selectedPortionPrice: foodItem.portions?.[selectedPortion] ? foodItem.portionPrices?.[selectedPortion] : undefined,
            selectedSpiceLevel: selectedSpiceLevel as SpiceLevel,
            isEcoFriendlyContainer: useEcoContainer,
            ecoContainerCharge: useEcoContainer ? foodItem.ecoContainerCharge : undefined,
            comboSelections,
          };
          onAddToCart?.(foodItem, newQuantity, customizations, firstDay.day, firstDay.date);
        }

        const action = newQuantity > currentQuantity ? 'increased' : 'decreased';
      } else if (newQuantity === 0 && existingDays.length > 0) {
        existingDays.forEach(({ day }) => {
          localCart.removeAllLinesForFood(day, foodItem._id);
        });
        refreshCart?.();

      }
    }
  };

  // Handle auto-add for day-wise categories
  const handleAddToDayWiseCategory = async (foodItem: FoodItem, dayGroup: any, customizations: CartCustomizations) => {
    console.log('[FoodDetailsDialog] handleAddToDayWiseCategory called with:', {
      foodItemId: foodItem._id,
      foodItemName: foodItem.name,
      dayGroup,
      customizations
    });

    // Fetch all available dates and find the matching date option for this date
    // IMPORTANT: Search by date string (YYYY-MM-DD) not by day type to avoid date shifting
    const availableDates = await generateAvailableDatesFromAPI(false); // Only enabled dates
    const dayOption = availableDates.find(d => d.date === dayGroup.date);

    // Use dayOption.day (from API) instead of dayGroup.day (calculated incorrectly)
    const dayName = dayOption?.day || dayGroup.day;
    const dayType = dayName as DayType;

    if (!dayOption || !dayOption.enabled) {
      // Day is not available, show error message
      showErrorNotification(
        showNotification,
        `${dayName} is not available for ordering. Please choose a different item.`,
        'Day Unavailable'
      );
      return;
    }

    try {
      console.log('[FoodDetailsDialog] Calling onAddToCart with:', {
        foodItem,
        quantity: 1,
        customizations,
        dayType,
        date: dayOption?.date || ''
      });

      // Add item to cart for the designated day
      onAddToCart?.(
        foodItem,
        1, // Default quantity of 1
        customizations,
        dayType,
        dayOption?.date || ''
      );

      // Show success message with formatted date

      // Close dialog
      onClose();
    } catch (error) {
      console.error('Error adding item to cart:', error);
      showErrorNotification(
        showNotification,
        'Failed to add item to cart. Please try again.',
        'Error'
      );
    }
  };

  const handleAddToCart = () => {
    if (!foodItem) return;

    // Ensure combo selections are initialized (defensive check)
    let finalComboSelections = comboSelections;
    if (foodItem.hasCombo && foodItem.sections && Object.keys(comboSelections).length === 0) {
      // Initialize defaults if not already set
      const defaults: Record<string, string[]> = {};
      foodItem.sections.forEach((section) => {
        // Count items with isDefault=true
        const defaultItems = section.selectedItems.filter(item => item.isDefault);

        // Determine if this section uses checkboxes (multi-select) or radio buttons (single-select)
        const useCheckboxes = !section.isRequired || (section.maxSelection !== undefined && section.maxSelection > 1);

        if (useCheckboxes) {
          // Multi-select: use array
          if (defaultItems.length > 0) {
            defaults[section._id] = defaultItems.map(item => item._id);
          } else if (section.isRequired && section.minSelection && section.minSelection > 0) {
            // Required multi-select: select minimum number of items
            defaults[section._id] = section.selectedItems.slice(0, section.minSelection).map(item => item._id);
          } else {
            // Optional multi-select: start with empty array
            defaults[section._id] = [];
          }
        } else {
          // Single-select: use array with single element
          if (defaultItems.length === 1 && defaultItems[0]._id) {
            // Exactly one default: select it
            defaults[section._id] = [defaultItems[0]._id];
          } else if (defaultItems.length > 1) {
            // Multiple defaults: select the first one
            if (defaultItems[0]._id) {
              defaults[section._id] = [defaultItems[0]._id];
            }
          } else if (section.selectedItems.length === 1 && section.selectedItems[0]._id) {
            // No defaults: auto-select single item section
            defaults[section._id] = [section.selectedItems[0]._id];
          } else if (section.selectedItems.length > 0 && section.selectedItems[0]._id) {
            // No defaults and multiple items: select the first item
            defaults[section._id] = [section.selectedItems[0]._id];
          }
        }
      });
      finalComboSelections = defaults;
    }

    if ((comboNeedsOverallSpice(foodItem) && !selectedSpiceLevel.trim()) || sectionsMissingSpice(foodItem, finalComboSelections).length > 0 || optionsMissingSpice(foodItem, finalComboSelections).length > 0) {
      showErrorNotification(
        showNotification,
        'Please select a spice level before adding this item to your cart.',
        'Spice level required'
      );
      return;
    }

    // Validate combo selections for all sections
    if (foodItem.hasCombo && foodItem.sections) {
      for (const section of foodItem.sections) {
        const selection = finalComboSelections[section._id];
        const selectedCount = Array.isArray(selection) ? selection.length : (selection ? 1 : 0);

        // Check minimum selection
        if (section.minSelection && selectedCount < section.minSelection) {
          showErrorNotification(
            showNotification,
            `Please select at least ${section.minSelection} item(s) from ${section.title}`,
            'Selection Required'
          );
          return; // Early return to prevent adding to cart
        }

        // Check maximum selection
        if (section.maxSelection && selectedCount > section.maxSelection) {
          showErrorNotification(
            showNotification,
            `Please select no more than ${section.maxSelection} item(s) from ${section.title}`,
            'Too Many Selections'
          );
          return; // Early return to prevent adding to cart
        }
      }
    }

    // Use the dayGroup passed from props if available (from day-wise category section)
    // Otherwise, search for it in the categories (fallback for flat categories)
    let targetDayGroup = dayGroup;
    if (!targetDayGroup) {
      const { category, dayGroup: foundDayGroup } = getCategoryForItem(foodItem._id);
      targetDayGroup = foundDayGroup;
    }

    const customizations: CartCustomizations = {
      selectedPortion: foodItem.portions?.[selectedPortion] || '',
      selectedPortionPrice: foodItem.portions?.[selectedPortion] ? foodItem.portionPrices?.[selectedPortion] : undefined,
      selectedSpiceLevel: selectedSpiceLevel as SpiceLevel,
      isEcoFriendlyContainer: useEcoContainer,
      ecoContainerCharge: useEcoContainer ? foodItem.ecoContainerCharge : undefined,
      comboSelections: pruneComboSpice(foodItem, finalComboSelections),
      // what the customer wrote in the Special instructions box (only items that have the box)
      notes: foodItem.allowInstructions ? cleanItemInstructions(instructions) : undefined,
    };

    console.log('[FoodDetailsDialog] Created customizations:', {
      customizations,
      selectedPortionIndex: selectedPortion,
      portions: foodItem.portions,
      portionPrices: foodItem.portionPrices
    });

    if (editLine) {
      localCart.replaceLine(editLine.day, editLine.line.lineId, foodItem, customizations);
      refreshCart?.();
      onClose();
      return;
    }

    if (targetDayGroup) {
      // For day-wise categories, auto-add to the designated day
      handleAddToDayWiseCategory(foodItem, targetDayGroup, customizations);
    } else {
      // For flat categories or when no dayGroup is found, show day selection popup
      // The popup will handle adding the item with the customizations
      onOpenDaySelection?.(customizations);
      onClose();
    }
  };

  const handleClose = () => {
    setQuantity(currentQuantity);
    setSelectedPortion(0);
    setSelectedSpiceLevel('');
    setUseEcoContainer(false);
    setInstructions('');
    setComboSelections({});
    onClose();
  };

  if (!foodItem) return null;

  const spiceRequiredIncomplete = Boolean(
    (comboNeedsOverallSpice(foodItem) && !selectedSpiceLevel.trim()) || sectionsMissingSpice(foodItem, comboSelections).length > 0 || optionsMissingSpice(foodItem, comboSelections).length > 0
  );

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth={false}
      // phones: a rounded sheet that slides up from the bottom and leaves a strip of the menu showing above it
      TransitionComponent={isMobile ? SheetSlide : undefined}
      sx={{ '& .MuiDialog-container': { alignItems: { xs: 'flex-end', sm: 'center' } } }}
      PaperProps={{
        sx: {
          width: isMobile ? '100%' : '700px',
          maxWidth: '100vw',
          height: isMobile ? '92dvh' : undefined,
          maxHeight: isMobile ? '92dvh' : '85vh',
          borderRadius: isMobile ? '28px 28px 0 0' : '24px',
          overflow: 'hidden',
          m: 0,
          backgroundColor: '#FFFEFB',
          boxShadow: '0 40px 80px -24px rgba(31, 23, 18, 0.45)',
        },
      }}
    >
      <DialogContent
        sx={{
          p: 0,
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          overflow: 'hidden',
        }}
      >
        {/* grab handle: tells phone users this is a sheet they can dismiss */}
        {isMobile && (
          <Box aria-hidden sx={{ position: 'absolute', top: 8, left: '50%', transform: 'translateX(-50%)', width: 40, height: 4, borderRadius: 2, background: 'rgba(255,252,245,0.85)', boxShadow: '0 1px 4px rgba(20,10,0,0.35)', zIndex: 11 }} />
        )}

        {/* Close Button */}
        <IconButton
          onClick={handleClose}
          sx={{
            position: 'absolute',
            top: 20,
            right: 16,
            zIndex: 10,
            backgroundColor: 'rgba(255, 252, 245, 0.9)',
            backdropFilter: 'blur(8px)',
            boxShadow: '0 4px 14px rgba(31, 23, 18, 0.25)',
            transition: 'transform 0.2s ease, background-color 0.2s ease',
            '&:hover': {
              backgroundColor: '#FFFEFB',
              transform: 'scale(1.06)',
            },
          }}
        >
          <IconX size={20} />
        </IconButton>

        {/* Food photos: swipe through them, + opens one to zoom */}
        <ItemImageGallery name={foodItem.name} images={foodItem.images && foodItem.images.length > 1 ? foodItem.images : [foodItem.url]} />

        {/* Scrollable Content */}
        <Box
          sx={{
            flex: 1,
            overflowY: 'auto',
            pt: 2.5,
            px: { xs: 2.5, sm: 5.25 },
            pb: 10,
          }}
        >
          {/* Title and Price */}
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, mb: 1.5 }}>
            <VegIndicator isVeg={foodItem.veg} size={18} />
            <Box sx={{ flex: 1 }}>
              <Typography variant="h5" sx={{ fontFamily: 'var(--font-display), Georgia, serif', fontWeight: 600, mb: 0.5, fontSize: { xs: '1.5rem', sm: '1.75rem' }, lineHeight: 1.2, color: '#1F1712', textWrap: 'balance' }}>
                {foodItem.name}
              </Typography>
              {foodItem.price != null && (
                <Typography variant="h6" sx={{ fontFamily: 'var(--font-inter), system-ui, sans-serif', color: '#8A6420', fontWeight: 700, fontSize: '1.125rem', fontVariantNumeric: 'tabular-nums' }}>
                  {foodItem.portions && foodItem.portions.length > 0 ? 'Starting at ' : ''}
                  {`$${foodItem.price.toFixed(2)}`}
                </Typography>
              )}
            </Box>
          </Box>

          {/* Description */}
          {foodItem.description && (
            <Typography
              variant="body1"
              sx={{ color: '#5C4F40', mb: 3, mt: 1.5, lineHeight: 1.7, fontSize: '0.9688rem', textWrap: 'pretty' }}
            >
              {foodItem.description}
            </Typography>
          )}

          {/* Allergens the dish contains: icons and "Contains: ..." */}
          {cleanAllergens(foodItem.allergens).length > 0 && (
            <Box sx={{ mb: 3, mt: foodItem.description ? 0 : 1.5 }}>
              <AllergenContains allergens={foodItem.allergens} />
            </Box>
          )}

          {/* Portion Selector */}
          {foodItem.portions && foodItem.portionPrices && (
            <PortionSelector
              portions={foodItem.portions}
              portionPrices={foodItem.portionPrices}
              selectedPortion={selectedPortion}
              onPortionChange={setSelectedPortion}
            />
          )}

          {/* Spice Level Selector */}
          {comboNeedsOverallSpice(foodItem) && (
            <Box sx={{ mb: 2.5 }}>
              <SpiceLevelSelector
                spiceLevels={foodItem.spiceLevel}
                selectedSpiceLevel={selectedSpiceLevel}
                onSpiceLevelChange={setSelectedSpiceLevel}
                variant="chips"
                prominentLabel
                label="Spice"
              />
            </Box>
          )}

          {/* Combo Sections */}
          {foodItem.hasCombo && foodItem.sections && foodItem.sections.length > 0 && (
            <Box sx={{ mb: 2 }}>
              <Typography variant="h6" sx={{ fontFamily: 'var(--font-display), Georgia, serif', fontWeight: 600, fontSize: '1.25rem', color: '#1F1712', mb: 2 }}>
                Customize Your Combo
              </Typography>
              {foodItem.sections.map((section) => {
                // Ensure selectedValue is always a string, never undefined/null
                const selectedValue = comboSelections?.[section._id] || '';
                return (
                  <ComboSectionComponent
                    key={section._id}
                    section={section}
                    selectedValue={selectedValue}
                    onSelect={handleComboSelection}
                    spiceLevels={foodItem.hasSpiceLevel ? foodItem.spiceLevel : undefined}
                    spiceValue={getSectionSpice(comboSelections, section._id) ?? ''}
                    onSpiceChange={(sectionId, level) => setComboSelections((current) => withSectionSpice(current, sectionId, level))}
                    itemSpice={pickedSpiceOptions(foodItem, comboSelections).filter((p) => p.section._id === section._id)}
                    onItemSpiceChange={(sectionId, optionId, level) => setComboSelections((current) => withOptionSpice(current, sectionId, optionId, level))}
                  />
                );
              })}
            </Box>
          )}
          {/* Special instructions (only for items that have the box) */}
          {foodItem.allowInstructions && (
            <Box sx={{ mb: 2 }}>
              <Typography component="label" htmlFor="special-instructions" sx={{ display: 'block', fontWeight: 600, fontSize: '0.95rem', color: '#3C230A', mb: 0.75 }}>
                Special instructions (optional)
              </Typography>
              <TextField
                id="special-instructions"
                fullWidth
                multiline
                minRows={2}
                maxRows={4}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value.slice(0, INSTRUCTIONS_MAX))}
                helperText={`${instructions.length}/${INSTRUCTIONS_MAX}`}
                slotProps={{ htmlInput: { maxLength: INSTRUCTIONS_MAX } }}
                sx={{ '& .MuiOutlinedInput-root': { borderRadius: '12px', backgroundColor: '#FFFFFF' } }}
              />
            </Box>
          )}
          {/* Eco-Friendly Container: last thing in the form */}
          {foodItem.isEcoFriendlyContainer && (
            <Box
              component="button"
              type="button"
              role="checkbox"
              aria-checked={useEcoContainer}
              onClick={() => setUseEcoContainer((v) => !v)}
              sx={{
                mt: 1, mb: 1, width: '100%', display: 'flex', alignItems: 'center', gap: 1.5, p: 1.75, textAlign: 'left',
                font: 'inherit', cursor: 'pointer', borderRadius: '16px',
                border: '2px solid', borderColor: useEcoContainer ? '#2E7D32' : '#A5D6A7',
                backgroundColor: useEcoContainer ? '#E8F5E9' : '#F4FBF4',
                transition: 'background-color 0.2s ease, border-color 0.2s ease',
                '&:focus-visible': { outline: '2px solid #2E7D32', outlineOffset: 2 },
              }}
            >
              <Box sx={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center', backgroundColor: useEcoContainer ? '#2E7D32' : '#C8E6C9', color: useEcoContainer ? '#fff' : '#2E7D32' }}>
                <IconRecycle size={22} />
              </Box>
              <Typography sx={{ flex: 1, fontWeight: 700, color: '#1B5E20', fontSize: '1rem' }}>Eco-friendly container</Typography>
              {foodItem.ecoContainerCharge ? (
                <Typography sx={{ color: '#1B5E20', fontWeight: 700 }}>+${foodItem.ecoContainerCharge.toFixed(2)}</Typography>
              ) : null}
              <Box sx={{ width: 26, height: 26, borderRadius: '8px', flexShrink: 0, display: 'grid', placeItems: 'center', border: '2px solid #2E7D32', backgroundColor: useEcoContainer ? '#2E7D32' : '#fff', color: '#fff' }}>
                {useEcoContainer && <IconCheck size={18} stroke={3} />}
              </Box>
            </Box>
          )}

        </Box>

        {/* Bottom Bar */}
        <Box
          sx={{
            flexShrink: 0,
            backgroundColor: '#FFFEFB',
            borderTop: '1px solid rgba(184, 137, 59, 0.3)',
            pt: 1.5,
            px: { xs: 2, sm: 5.25 },
            pb: 2,
            display: 'flex',
            justifyContent: 'flex-end',
            alignItems: 'center',
            gap: 2,
            boxShadow: '0 -12px 24px -16px rgba(60, 35, 10, 0.25)',
          }}
        >
          {editLine || quantity === 0 ? (
            <Button
              variant="contained"
              onClick={handleAddToCart}
              disabled={false}
              sx={{
                backgroundColor: '#1F1712',
                color: '#F6D58E',
                textTransform: 'none',
                fontWeight: 600,
                letterSpacing: '0.02em',
                px: 4,
                py: 1.5,
                borderRadius: 999,
                transition: 'background-color 0.2s ease, transform 0.15s ease',
                '&:hover': {
                  backgroundColor: '#3A2A14',
                },
                '&:active': { transform: 'scale(0.98)' },
                '&.Mui-disabled': {
                  backgroundColor: '#E6DED1',
                  color: '#9A8F80',
                },
              }}
            >
              {editLine ? 'Save changes' : 'Add to Cart'}
            </Button>
          ) : (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
                backgroundColor: '#1F1712',
                borderRadius: 999,
                px: 1.5,
                py: 0.5,
              }}
            >
              <IconButton
                onClick={() => handleQuantityChange(Math.max(0, quantity - 1))}
                sx={{
                  color: '#F6D58E',
                  '&:hover': {
                    backgroundColor: 'rgba(246,213,142,0.12)',
                  },
                }}
              >
                <IconMinus size={20} />
              </IconButton>
              <Typography
                sx={{
                  color: '#F6D58E',
                  fontWeight: 600,
                  minWidth: '40px',
                  textAlign: 'center',
                }}
              >
                {quantity}
              </Typography>
              <IconButton
                onClick={() => handleQuantityChange(quantity + 1)}
                disabled={spiceRequiredIncomplete}
                sx={{
                  color: '#F6D58E',
                  '&:hover': {
                    backgroundColor: 'rgba(246,213,142,0.12)',
                  },
                  '&.Mui-disabled': {
                    color: 'rgba(255,255,255,0.4)',
                  },
                }}
              >
                <IconPlus size={20} />
              </IconButton>
            </Box>
          )}
        </Box>
      </DialogContent>
    </Dialog>
  );
}
