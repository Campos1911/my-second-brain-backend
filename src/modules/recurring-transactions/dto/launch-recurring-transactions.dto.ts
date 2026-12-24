import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';

export class LaunchRecurringTransactionsDto {
  /**
   * Mês alvo do lançamento (1-12).
   * @example 3
   */
  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;

  /**
   * Ano alvo do lançamento.
   * @example 2026
   */
  @IsInt()
  @Min(2024)
  @Max(2100)
  year!: number;

  /**
   * Quando true, confirma o relançamento (substitui lançamentos existentes do mês).
   */
  @IsBoolean()
  @IsOptional()
  confirm?: boolean = false;
}
