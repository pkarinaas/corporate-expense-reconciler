import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import {
  CreatePettyCashAdjustmentInput,
  PettyCashAdjustment,
  toCashFundImpact,
} from '../../../../core/models/petty-cash.model';
import { PettyCashService } from '../../../../core/services/petty-cash.service';
import { formatDisplayDate } from '../../utils/expense-formatters';
import {
  calculatePettyCashSummary,
  formatSignedArsCurrency,
  getCashAdjustmentTypeLabel,
} from '../../utils/petty-cash-formatters';
import { PettyCashDeleteModal } from '../petty-cash-delete-modal/petty-cash-delete-modal';
import { PettyCashFormModal } from '../petty-cash-form-modal/petty-cash-form-modal';

export interface PettyCashAdjustmentItemView {
  readonly adjustment: PettyCashAdjustment;
  readonly formattedAmount: string;
  readonly isInflow: boolean;
  readonly formattedDate: string;
  readonly typeLabel: string;
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function sortAdjustmentsDescending(
  items: readonly PettyCashAdjustment[],
): PettyCashAdjustment[] {
  return [...items].sort((a, b) => {
    const dateDiff = b.adjustment_date.localeCompare(a.adjustment_date);
    if (dateDiff !== 0) {
      return dateDiff;
    }
    return b.created_at.localeCompare(a.created_at);
  });
}

/**
 * Petty cash section displaying real-time cash balance and CRUD list of adjustments for the active range.
 */
@Component({
  selector: 'app-petty-cash-section',
  imports: [PettyCashFormModal, PettyCashDeleteModal],
  templateUrl: './petty-cash-section.html',
  styleUrl: './petty-cash-section.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PettyCashSection {
  private readonly pettyCashService = inject(PettyCashService);

  readonly fromDate = input.required<string>();
  readonly toDate = input.required<string>();
  readonly cashExpensesTotal = input.required<number>();
  readonly dateRangeError = input<string | null>(null);

  private loadSequence = 0;

  protected readonly adjustments = signal<PettyCashAdjustment[]>([]);
  protected readonly isLoading = signal<boolean>(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly feedbackMessage = signal<string | null>(null);

  protected readonly isFormModalOpen = signal<boolean>(false);
  protected readonly editingAdjustment = signal<PettyCashAdjustment | null>(null);
  protected readonly isSaving = signal<boolean>(false);
  protected readonly formError = signal<string | null>(null);

  protected readonly deletingAdjustment = signal<PettyCashAdjustment | null>(null);
  protected readonly isDeleting = signal<boolean>(false);
  protected readonly deleteError = signal<string | null>(null);

  protected readonly summary = computed(() =>
    calculatePettyCashSummary(this.adjustments(), this.cashExpensesTotal()),
  );

  protected readonly adjustmentItems = computed<PettyCashAdjustmentItemView[]>(() =>
    this.adjustments().map((adjustment) => {
      const impact = toCashFundImpact(adjustment.amount);
      return {
        adjustment,
        formattedAmount: formatSignedArsCurrency(impact),
        isInflow: impact >= 0,
        formattedDate: formatDisplayDate(adjustment.adjustment_date),
        typeLabel: getCashAdjustmentTypeLabel(adjustment.adjustment_type),
      };
    }),
  );

  protected readonly defaultModalDate = computed(() => {
    const to = this.toDate();
    if (ISO_DATE_PATTERN.test(to)) {
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
        now.getDate(),
      ).padStart(2, '0')}`;
      return today >= this.fromDate() && today <= to ? today : to;
    }
    return this.fromDate();
  });

  protected readonly deletingFormattedAmount = computed(() => {
    const target = this.deletingAdjustment();
    return target ? formatSignedArsCurrency(toCashFundImpact(target.amount)) : '';
  });

  constructor() {
    effect(() => {
      const from = this.fromDate();
      const to = this.toDate();

      if (!ISO_DATE_PATTERN.test(from) || !ISO_DATE_PATTERN.test(to)) {
        return;
      }

      if (from > to) {
        this.loadSequence++;
        this.isLoading.set(false);
        return;
      }

      void this.loadAdjustmentsForRange(from, to);
    });
  }

  protected retryLoad(): void {
    const from = this.fromDate();
    const to = this.toDate();
    if (!ISO_DATE_PATTERN.test(from) || !ISO_DATE_PATTERN.test(to) || from > to) {
      return;
    }
    void this.loadAdjustmentsForRange(from, to);
  }

  protected openCreateModal(): void {
    this.feedbackMessage.set(null);
    this.formError.set(null);
    this.editingAdjustment.set(null);
    this.isFormModalOpen.set(true);
  }

  protected openEditModal(adjustment: PettyCashAdjustment): void {
    this.feedbackMessage.set(null);
    this.formError.set(null);
    this.editingAdjustment.set(adjustment);
    this.isFormModalOpen.set(true);
  }

  protected closeFormModal(): void {
    this.isFormModalOpen.set(false);
    this.editingAdjustment.set(null);
    this.formError.set(null);
  }

  protected async saveAdjustment(input: CreatePettyCashAdjustmentInput): Promise<void> {
    if (this.isSaving()) {
      return;
    }

    this.isSaving.set(true);
    this.formError.set(null);
    const editingTarget = this.editingAdjustment();

    try {
      const saved = editingTarget
        ? await this.pettyCashService.updateAdjustment(editingTarget.id, input)
        : await this.pettyCashService.createAdjustment(input);

      const isWithinActiveRange =
        saved.adjustment_date >= this.fromDate() && saved.adjustment_date <= this.toDate();

      this.adjustments.update((items) => {
        const remaining = items.filter((item) => item.id !== saved.id);
        if (!isWithinActiveRange) {
          return remaining;
        }
        return sortAdjustmentsDescending([...remaining, saved]);
      });

      this.isFormModalOpen.set(false);
      this.editingAdjustment.set(null);

      if (!isWithinActiveRange) {
        this.feedbackMessage.set(
          'Movimiento guardado. Su fecha quedó fuera del rango visible actual.',
        );
      } else {
        this.feedbackMessage.set(
          editingTarget
            ? 'Movimiento actualizado correctamente.'
            : 'Movimiento de caja chica registrado correctamente.',
        );
      }
    } catch (error: unknown) {
      this.formError.set(
        error instanceof Error
          ? error.message
          : 'No se pudo guardar el movimiento de caja chica.',
      );
    } finally {
      this.isSaving.set(false);
    }
  }

  protected openDeleteModal(adjustment: PettyCashAdjustment): void {
    this.feedbackMessage.set(null);
    this.deleteError.set(null);
    this.deletingAdjustment.set(adjustment);
  }

  protected closeDeleteModal(): void {
    this.deletingAdjustment.set(null);
    this.deleteError.set(null);
  }

  protected async confirmDeleteAdjustment(): Promise<void> {
    const target = this.deletingAdjustment();
    if (!target || this.isDeleting()) {
      return;
    }

    this.isDeleting.set(true);
    this.deleteError.set(null);

    try {
      await this.pettyCashService.deleteAdjustment(target.id);
      this.adjustments.update((items) => items.filter((item) => item.id !== target.id));
      this.deletingAdjustment.set(null);
      this.feedbackMessage.set('Movimiento eliminado correctamente.');
    } catch (error: unknown) {
      this.deleteError.set(
        error instanceof Error
          ? error.message
          : 'No se pudo eliminar el movimiento de caja chica.',
      );
    } finally {
      this.isDeleting.set(false);
    }
  }

  private async loadAdjustmentsForRange(fromDate: string, toDate: string): Promise<void> {
    const sequence = ++this.loadSequence;
    this.isLoading.set(true);
    this.loadError.set(null);

    try {
      const items = await this.pettyCashService.getAdjustmentsByDateRange(fromDate, toDate);
      if (sequence !== this.loadSequence) {
        return;
      }
      this.adjustments.set(items);
    } catch (error: unknown) {
      if (sequence !== this.loadSequence) {
        return;
      }
      this.adjustments.set([]);
      this.loadError.set(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar los movimientos de caja chica.',
      );
    } finally {
      if (sequence === this.loadSequence) {
        this.isLoading.set(false);
      }
    }
  }
}
