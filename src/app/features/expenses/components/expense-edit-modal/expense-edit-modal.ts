import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  OnInit,
  output,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {
  Expense,
  PaymentMethod,
  UpdateExpenseInput,
} from '../../../../core/models/expense.model';

/**
 * Modal dialog with a typed reactive form to edit an existing expense.
 */
@Component({
  selector: 'app-expense-edit-modal',
  imports: [ReactiveFormsModule],
  templateUrl: './expense-edit-modal.html',
  styleUrl: './expense-edit-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onClose()',
  },
})
export class ExpenseEditModal implements OnInit {
  private readonly formBuilder = inject(NonNullableFormBuilder);

  readonly expense = input.required<Expense>();
  readonly isSaving = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);

  readonly saved = output<UpdateExpenseInput>();
  readonly closed = output<void>();

  readonly editForm = this.formBuilder.group({
    payment_method: this.formBuilder.control<PaymentMethod>('credit_card', [Validators.required]),
    merchant: ['', [Validators.required, Validators.maxLength(160)]],
    concept: ['', [Validators.required, Validators.maxLength(120)]],
    purchase_date: ['', [Validators.required]],
    total_amount: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0.01)],
    }),
    receipt_number: ['', [Validators.maxLength(64)]],
  });

  private readonly formEvents = toSignal(this.editForm.events, { initialValue: null });

  protected readonly selectedPaymentMethod = computed<PaymentMethod>(() => {
    this.formEvents();
    return this.editForm.controls.payment_method.value;
  });

  protected readonly merchantError = computed(() => {
    this.formEvents();
    const control = this.editForm.controls.merchant;
    if (!control.touched || control.valid) {
      return null;
    }
    return control.hasError('required')
      ? 'La razón social es obligatoria.'
      : 'La razón social supera el largo máximo permitido.';
  });

  protected readonly conceptError = computed(() => {
    this.formEvents();
    const control = this.editForm.controls.concept;
    if (!control.touched || control.valid) {
      return null;
    }
    return control.hasError('required')
      ? 'El concepto es obligatorio.'
      : 'El concepto supera el largo máximo permitido.';
  });

  protected readonly purchaseDateError = computed(() => {
    this.formEvents();
    const control = this.editForm.controls.purchase_date;
    return control.touched && control.invalid ? 'La fecha es obligatoria.' : null;
  });

  protected readonly totalAmountError = computed(() => {
    this.formEvents();
    const control = this.editForm.controls.total_amount;
    if (!control.touched || control.valid) {
      return null;
    }
    return control.hasError('required')
      ? 'El importe es obligatorio.'
      : 'Ingresá un importe mayor a cero.';
  });

  ngOnInit(): void {
    const target = this.expense();
    this.editForm.reset({
      payment_method: target.payment_method,
      merchant: target.merchant,
      concept: target.concept,
      purchase_date: target.purchase_date,
      total_amount: target.total_amount,
      receipt_number: target.receipt_number ?? '',
    });
  }

  protected selectPaymentMethod(method: PaymentMethod): void {
    this.editForm.controls.payment_method.setValue(method);
    this.editForm.controls.payment_method.markAsDirty();
  }

  protected onClose(): void {
    if (!this.isSaving()) {
      this.closed.emit();
    }
  }

  protected onSubmit(): void {
    this.editForm.markAllAsTouched();
    if (this.editForm.invalid || this.isSaving()) {
      return;
    }

    const raw = this.editForm.getRawValue();
    const parsedAmount = raw.total_amount === null ? NaN : Number(raw.total_amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return;
    }

    this.saved.emit({
      payment_method: raw.payment_method,
      merchant: raw.merchant.trim(),
      concept: raw.concept.trim(),
      purchase_date: raw.purchase_date,
      total_amount: parsedAmount,
      receipt_number: raw.receipt_number.trim() || null,
    });
  }
}
