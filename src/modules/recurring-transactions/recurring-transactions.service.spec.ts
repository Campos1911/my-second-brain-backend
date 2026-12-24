import { Test, TestingModule } from '@nestjs/testing';
import { RecurringTransactionsService } from './recurring-transactions.service';
import { PrismaService } from '../../prisma/prisma.service';
import { NotFoundException } from '@nestjs/common';
import { Prisma, PaymentMethod } from '../../generated/prisma/client';

const mockPrismaService = {
  recurringTransaction: {
    create: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  category: {
    findFirst: jest.fn(),
  },
  transaction: {
    create: jest.fn(),
    createMany: jest.fn(),
    count: jest.fn(),
    deleteMany: jest.fn(),
  },
  $transaction: jest.fn(async (callback) => {
    return await callback(mockPrismaService);
  }),
};

describe('RecurringTransactionsService', () => {
  let service: RecurringTransactionsService;
  let prisma: typeof mockPrismaService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RecurringTransactionsService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
      ],
    }).compile();

    service = module.get<RecurringTransactionsService>(
      RecurringTransactionsService,
    );
    prisma = module.get(PrismaService);

    jest.clearAllMocks();
  });

  describe('create', () => {
    const userId = 'user-1';
    const dto = {
      amount: 55.9,
      description: 'Netflix',
      startDate: '2024-01-10T00:00:00.000Z',
      durationMonths: 12,
      categoryId: 'category-1',
      paymentMethod: PaymentMethod.CREDIT,
    };

    it('deve cadastrar um gasto padrão com duração em meses', async () => {
      prisma.category.findFirst.mockResolvedValue({
        id: dto.categoryId,
        name: 'Assinaturas',
        type: 'EXPENSE',
      });

      const expectedRecord = {
        id: 'recurrence-1',
        amount: new Prisma.Decimal(dto.amount),
        description: dto.description,
        startDate: new Date(dto.startDate),
        durationMonths: 12,
        isActive: true,
        paymentMethod: dto.paymentMethod,
        categoryId: dto.categoryId,
        userId,
      };

      prisma.recurringTransaction.create.mockResolvedValue(expectedRecord);

      const result = await service.create(userId, dto);

      expect(prisma.category.findFirst).toHaveBeenCalledWith({
        where: {
          id: dto.categoryId,
          OR: [{ userId }, { userId: null }],
          deletedAt: null,
        },
      });
      expect(prisma.recurringTransaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            durationMonths: 12,
            description: 'Netflix',
          }),
        }),
      );
      expect(result).toEqual(expectedRecord);
    });

    it('deve cadastrar um gasto padrão sem término (durationMonths null)', async () => {
      prisma.category.findFirst.mockResolvedValue({ id: dto.categoryId });
      prisma.recurringTransaction.create.mockResolvedValue({ id: 'r1' });

      await service.create(userId, { ...dto, durationMonths: null });

      expect(prisma.recurringTransaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ durationMonths: null }),
        }),
      );
    });

    it('deve lançar NotFoundException se a categoria não existir ou for inacessível', async () => {
      prisma.category.findFirst.mockResolvedValue(null);

      await expect(service.create(userId, dto)).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.recurringTransaction.create).not.toHaveBeenCalled();
    });
  });

  describe('isEligibleForMonth', () => {
    it('deve considerar elegível quando dentro da duração (mês inicial e último mês inclusos)', () => {
      const start = new Date('2026-01-01T00:00:00.000Z');
      expect(service.isEligibleForMonth(start, 3, 1, 2026)).toBe(true); // mês inicial
      expect(service.isEligibleForMonth(start, 3, 3, 2026)).toBe(true); // último mês da duração
      expect(service.isEligibleForMonth(start, 3, 4, 2026)).toBe(false); // mês após duração
    });

    it('deve considerar elegível sem término a partir do início', () => {
      const start = new Date('2026-01-01T00:00:00.000Z');
      expect(service.isEligibleForMonth(start, null, 12, 2030)).toBe(true);
      expect(service.isEligibleForMonth(start, null, 12, 2025)).toBe(false);
    });

    it('não deve ser elegível antes do início', () => {
      const start = new Date('2026-06-01T00:00:00.000Z');
      expect(service.isEligibleForMonth(start, null, 5, 2026)).toBe(false);
    });
  });

  describe('launch', () => {
    const userId = 'user-1';

    it('deve lançar gastos elegíveis no mês alvo', async () => {
      prisma.transaction.count.mockResolvedValue(0);
      prisma.recurringTransaction.findMany.mockResolvedValue([
        {
          id: 'p1',
          amount: new Prisma.Decimal(100),
          description: 'Aluguel',
          startDate: new Date('2026-01-01T00:00:00.000Z'),
          durationMonths: null,
          isActive: true,
          paymentMethod: PaymentMethod.DEBIT,
          categoryId: 'cat-1',
          category: { id: 'cat-1', name: 'Moradia', type: 'EXPENSE' },
        },
        {
          id: 'p2',
          amount: new Prisma.Decimal(5000),
          description: 'Salário',
          startDate: new Date('2026-01-01T00:00:00.000Z'),
          durationMonths: 2,
          isActive: true,
          paymentMethod: PaymentMethod.DEBIT,
          categoryId: 'cat-2',
          category: { id: 'cat-2', name: 'Salário', type: 'INCOME' },
        },
      ]);
      prisma.transaction.createMany.mockResolvedValue({ count: 1 });

      const result = await service.launch(userId, {
        month: 3,
        year: 2026,
        confirm: false,
      });

      expect(result.needsConfirmation).toBe(false);
      expect(result.created).toBe(1);
      expect(prisma.transaction.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            description: 'Aluguel',
            recurringTransactionId: 'p1',
            date: new Date(Date.UTC(2026, 2, 1, 0, 0, 0, 0)),
          }),
        ],
      });
    });

    it('deve pedir confirmação quando mês já foi lançado', async () => {
      prisma.transaction.count.mockResolvedValue(2);

      const result = await service.launch(userId, {
        month: 3,
        year: 2026,
        confirm: false,
      });

      expect(result).toEqual({
        needsConfirmation: true,
        created: 0,
        removed: 0,
        existingCount: 2,
        month: 3,
        year: 2026,
      });
      expect(prisma.recurringTransaction.findMany).not.toHaveBeenCalled();
      expect(prisma.transaction.createMany).not.toHaveBeenCalled();
    });

    it('deve considerar lançamentos soft-deletados ao decidir confirmação (evita duplicidade oculta)', async () => {
      // Existe 1 lançamento do mês, mas ele foi soft-deletado pelo usuário.
      prisma.transaction.count.mockResolvedValue(1);

      const result = await service.launch(userId, {
        month: 3,
        year: 2026,
        confirm: false,
      });

      // Deve pedir confirmação (não recriar silenciosamente, o que deixaria órfão + duplicado)
      expect(result).toEqual({
        needsConfirmation: true,
        created: 0,
        removed: 0,
        existingCount: 1,
        month: 3,
        year: 2026,
      });
      expect(prisma.transaction.count).toHaveBeenCalledWith({
        where: {
          userId,
          recurringTransactionId: { not: null },
          date: {
            gte: new Date(Date.UTC(2026, 2, 1, 0, 0, 0, 0)),
            lt: new Date(Date.UTC(2026, 3, 1, 0, 0, 0, 0)),
          },
        },
      });
      expect(prisma.recurringTransaction.findMany).not.toHaveBeenCalled();
      expect(prisma.transaction.createMany).not.toHaveBeenCalled();
    });

    it('deve relançar (remover antigos e recriar) quando confirmado', async () => {
      prisma.transaction.count.mockResolvedValue(2);
      prisma.recurringTransaction.findMany.mockResolvedValue([
        {
          id: 'p1',
          amount: new Prisma.Decimal(150),
          description: 'Internet',
          startDate: new Date('2026-01-01T00:00:00.000Z'),
          durationMonths: null,
          isActive: true,
          paymentMethod: PaymentMethod.DEBIT,
          categoryId: 'cat-1',
          category: { id: 'cat-1', name: 'Casa', type: 'EXPENSE' },
        },
      ]);
      prisma.transaction.deleteMany.mockResolvedValue({ count: 2 });
      prisma.transaction.createMany.mockResolvedValue({ count: 1 });

      const result = await service.launch(userId, {
        month: 3,
        year: 2026,
        confirm: true,
      });

      expect(prisma.transaction.deleteMany).toHaveBeenCalledWith({
        where: {
          userId,
          recurringTransactionId: { not: null },
          date: {
            gte: new Date(Date.UTC(2026, 2, 1, 0, 0, 0, 0)),
            lt: new Date(Date.UTC(2026, 3, 1, 0, 0, 0, 0)),
          },
        },
      });
      expect(result).toMatchObject({
        needsConfirmation: false,
        created: 1,
        removed: 2,
      });
    });

    it('não deve criar transações quando não há padrões elegíveis', async () => {
      prisma.transaction.count.mockResolvedValue(0);
      prisma.recurringTransaction.findMany.mockResolvedValue([]);

      const result = await service.launch(userId, {
        month: 3,
        year: 2026,
        confirm: false,
      });

      expect(result.created).toBe(0);
      expect(prisma.transaction.createMany).not.toHaveBeenCalled();
    });

    it('deve buscar apenas padrões ativos e não deletados (padrão inativo não é lançado)', async () => {
      prisma.transaction.count.mockResolvedValue(0);
      prisma.recurringTransaction.findMany.mockResolvedValue([]);

      await service.launch(userId, { month: 3, year: 2026, confirm: false });

      expect(prisma.recurringTransaction.findMany).toHaveBeenCalledWith({
        where: { userId, deletedAt: null, isActive: true },
        select: expect.any(Object),
      });
    });

  });
});
