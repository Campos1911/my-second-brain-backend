import { Test, TestingModule } from '@nestjs/testing';
import { TransactionsService } from './transactions.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  NotFoundException,
  InternalServerErrorException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';

const mockPrismaService = {
  transaction: {
    create: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    findFirst: jest.fn(),
    aggregate: jest.fn(),
    update: jest.fn(),
    groupBy: jest.fn(),
  },
  category: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
  },
};

describe('TransactionsService', () => {
  let service: TransactionsService;
  let prisma: typeof mockPrismaService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransactionsService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
      ],
    }).compile();

    service = module.get<TransactionsService>(TransactionsService);
    prisma = module.get(PrismaService);

    jest.clearAllMocks();
  });

  describe('create', () => {
    const userId = 'user-uuid-1';
    const createDto = {
      amount: 150.5,
      description: 'Supermercado',
      categoryId: 'category-uuid-1',
      paymentMethod: 'DEBIT' as const,
    };

    it('deve criar uma transação com sucesso quando a categoria for encontrada', async () => {
      prisma.category.findFirst.mockResolvedValue({
        id: createDto.categoryId,
        name: 'Alimentação',
        type: 'EXPENSE',
      });

      const expectedResult = {
        id: 'transaction-uuid-1',
        amount: new Prisma.Decimal(createDto.amount),
        description: createDto.description,
        date: new Date(),
        paymentMethod: createDto.paymentMethod,
        category: {
          id: createDto.categoryId,
          name: 'Alimentação',
          type: 'EXPENSE',
        },
      };

      prisma.transaction.create.mockResolvedValue(expectedResult);

      const result = await service.create(userId, createDto);

      expect(prisma.category.findFirst).toHaveBeenCalledWith({
        where: {
          id: createDto.categoryId,
          OR: [{ userId }, { userId: null }],
          deletedAt: null,
        },
      });
      expect(result).toEqual(expectedResult);
    });

    it('deve lançar NotFoundException quando a categoria não for localizada', async () => {
      prisma.category.findFirst.mockResolvedValue(null);

      await expect(service.create(userId, createDto)).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.transaction.create).not.toHaveBeenCalled();
    });

    it('deve persistir data date-only como UTC meia-noite (sem deslocamento de fuso)', async () => {
      prisma.category.findFirst.mockResolvedValue({ id: createDto.categoryId });
      prisma.transaction.create.mockResolvedValue({ id: 'tx-1' });

      await service.create(userId, { ...createDto, date: '2026-03-10' });

      expect(prisma.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            date: new Date('2026-03-10T00:00:00.000Z'),
          }),
        }),
      );
    });

    it('não deve alterar ISO datetime com hora/timezone explícito (create)', async () => {
      prisma.category.findFirst.mockResolvedValue({ id: createDto.categoryId });
      prisma.transaction.create.mockResolvedValue({ id: 'tx-1' });

      await service.create(userId, { ...createDto, date: '2026-03-10T14:30:00.000Z' });

      expect(prisma.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            date: new Date('2026-03-10T14:30:00.000Z'),
          }),
        }),
      );
    });
  });

  describe('getSummary', () => {
    const userId = 'user-uuid-1';

    it('deve calcular o resumo financeiro com base nas agregações do Prisma', async () => {
      prisma.transaction.aggregate
        .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal(2000.0) } }) // Receita
        .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal(850.5) } }); // Despesa

      const result = await service.getSummary(userId, 3, 2024);

      expect(result).toEqual({
        income: 2000.0,
        expense: 850.5,
        balance: 1149.5,
      });
    });

    it('deve retornar valores zerados quando não houver transações correspondentes', async () => {
      prisma.transaction.aggregate
        .mockResolvedValueOnce({ _sum: { amount: null } })
        .mockResolvedValueOnce({ _sum: { amount: null } });

      const result = await service.getSummary(userId, 3, 2024);

      expect(result).toEqual({
        income: 0,
        expense: 0,
        balance: 0,
      });
    });

    it('deve aplicar os mesmos filtros combinados (mês/ano, categorias, método, busca) no resumo', async () => {
      prisma.transaction.aggregate
        .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal(100) } })
        .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal(40) } });

      await service.getSummary(userId, 3, 2026, 'cat-1,cat-2', 'CREDIT', 'merc');

      const expectedWhere = {
        userId,
        deletedAt: null,
        date: {
          gte: new Date(Date.UTC(2026, 2, 1, 0, 0, 0, 0)),
          lt: new Date(Date.UTC(2026, 3, 1, 0, 0, 0, 0)),
        },
        categoryId: { in: ['cat-1', 'cat-2'] },
        paymentMethod: 'CREDIT',
        OR: [
          { description: { contains: 'merc', mode: 'insensitive' } },
          { category: { name: { contains: 'merc', mode: 'insensitive' } } },
        ],
      };

      expect(prisma.transaction.aggregate).toHaveBeenNthCalledWith(1, {
        where: { ...expectedWhere, category: { type: 'INCOME' } },
        _sum: { amount: true },
      });
      expect(prisma.transaction.aggregate).toHaveBeenNthCalledWith(2, {
        where: { ...expectedWhere, category: { type: 'EXPENSE' } },
        _sum: { amount: true },
      });
    });
  });

  describe('findAll', () => {
    const userId = 'user-uuid-1';

    it('deve filtrar por descrição ou nome da categoria quando search for informado', async () => {
      prisma.transaction.count.mockResolvedValue(1);
      prisma.transaction.findMany.mockResolvedValue([
        {
          id: 'tx-1',
          amount: new Prisma.Decimal(10),
          description: 'Mercado Central',
          date: new Date('2026-03-10T00:00:00.000Z'),
          paymentMethod: 'DEBIT',
          category: { id: 'cat-1', name: 'Alimentação', type: 'EXPENSE' },
        },
      ]);

      const result = await service.findAll(
        userId,
        1,
        15,
        3,
        2026,
        undefined,
        undefined,
        '  Mercado  ',
      );

      const expectedWhere = {
        userId,
        deletedAt: null,
        date: {
          gte: new Date(Date.UTC(2026, 2, 1, 0, 0, 0, 0)),
          lt: new Date(Date.UTC(2026, 3, 1, 0, 0, 0, 0)),
        },
        OR: [
          { description: { contains: 'Mercado', mode: 'insensitive' } },
          { category: { name: { contains: 'Mercado', mode: 'insensitive' } } },
        ],
      };

      expect(prisma.transaction.count).toHaveBeenCalledWith({
        where: expectedWhere,
      });
      expect(prisma.transaction.findMany).toHaveBeenCalledWith({
        where: expectedWhere,
        take: 15,
        skip: 0,
        select: expect.any(Object),
        orderBy: { date: 'desc' },
      });
      expect(result.meta.total).toBe(1);
    });

    it('não deve aplicar filtro de busca quando search estiver ausente', async () => {
      prisma.transaction.count.mockResolvedValue(0);
      prisma.transaction.findMany.mockResolvedValue([]);

      await service.findAll(userId, 1, 20, 3, 2026);

      expect(prisma.transaction.count).toHaveBeenCalledWith({
        where: {
          userId,
          deletedAt: null,
          date: {
            gte: new Date(Date.UTC(2026, 2, 1, 0, 0, 0, 0)),
            lt: new Date(Date.UTC(2026, 3, 1, 0, 0, 0, 0)),
          },
        },
      });
    });

    it('deve aplicar filtros combinados (categorias, método, busca) na listagem', async () => {
      prisma.transaction.count.mockResolvedValue(0);
      prisma.transaction.findMany.mockResolvedValue([]);

      await service.findAll(userId, 2, 10, 3, 2026, 'cat-1,cat-2', 'CREDIT', 'pix');

      const expectedWhere = {
        userId,
        deletedAt: null,
        date: {
          gte: new Date(Date.UTC(2026, 2, 1, 0, 0, 0, 0)),
          lt: new Date(Date.UTC(2026, 3, 1, 0, 0, 0, 0)),
        },
        categoryId: { in: ['cat-1', 'cat-2'] },
        paymentMethod: 'CREDIT',
        OR: [
          { description: { contains: 'pix', mode: 'insensitive' } },
          { category: { name: { contains: 'pix', mode: 'insensitive' } } },
        ],
      };

      expect(prisma.transaction.count).toHaveBeenCalledWith({ where: expectedWhere });
      expect(prisma.transaction.findMany).toHaveBeenCalledWith({
        where: expectedWhere,
        take: 10,
        skip: 10,
        select: expect.any(Object),
        orderBy: { date: 'desc' },
      });
    });
  });

  describe('update', () => {
    const userId = 'user-uuid-1';

    it('deve atualizar transação existente e persistir data date-only como UTC meia-noite', async () => {
      prisma.transaction.findFirst.mockResolvedValueOnce({ id: 'tx-1', userId }); // existing transaction
      prisma.transaction.update.mockResolvedValue({ id: 'tx-1' });

      await service.update('tx-1', userId, {
        description: 'Ajuste',
        date: '2026-03-15',
        amount: 99.9,
      } as any);

      expect(prisma.transaction.update).toHaveBeenCalledWith({
        where: { id: 'tx-1' },
        data: {
          amount: new Prisma.Decimal(99.9),
          description: 'Ajuste',
          date: new Date('2026-03-15T00:00:00.000Z'),
          categoryId: undefined,
          paymentMethod: undefined,
        },
        select: expect.any(Object),
      });
    });

    it('não deve alterar ISO datetime com hora/timezone explícito (update)', async () => {
      prisma.transaction.findFirst.mockResolvedValueOnce({ id: 'tx-1', userId });
      prisma.transaction.update.mockResolvedValue({ id: 'tx-1' });

      await service.update('tx-1', userId, { date: '2026-03-10T14:30:00.000Z' } as any);

      expect(prisma.transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            date: new Date('2026-03-10T14:30:00.000Z'),
          }),
        }),
      );
    });

    it('deve lançar NotFoundException ao atualizar transação inexistente', async () => {
      prisma.transaction.findFirst.mockResolvedValue(null);

      await expect(service.update('tx-x', userId, { description: 'x' } as any)).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.transaction.update).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    const userId = 'user-uuid-1';

    it('deve aplicar soft delete (deletedAt) na transação do usuário', async () => {
      prisma.transaction.update.mockResolvedValue({ id: 'tx-1' });

      const result = await service.remove('tx-1', userId);

      expect(prisma.transaction.update).toHaveBeenCalledWith({
        where: { id: 'tx-1', userId, deletedAt: null },
        data: { deletedAt: expect.any(Date) },
      });
      expect(result).toEqual({ message: 'Transação removida com sucesso.' });
    });

    it('deve lançar NotFoundException quando transação não existir ou já removida', async () => {
      prisma.transaction.update.mockRejectedValue(new Error('not found'));

      await expect(service.remove('tx-x', userId)).rejects.toThrow(NotFoundException);
    });
  });

  describe('getCategoryBreakdown', () => {
    const userId = 'user-uuid-1';

    it('deve agrupar totais por categoria respeitando filtros e busca', async () => {
      prisma.transaction.groupBy.mockResolvedValue([
        {
          categoryId: 'cat-1',
          _sum: { amount: new Prisma.Decimal(300.5) },
          _count: { _all: 2 },
        },
        {
          categoryId: 'cat-2',
          _sum: { amount: new Prisma.Decimal(100) },
          _count: { _all: 1 },
        },
      ]);
      prisma.category.findMany.mockResolvedValue([
        { id: 'cat-1', name: 'Alimentação', type: 'EXPENSE' },
        { id: 'cat-2', name: 'Transporte', type: 'EXPENSE' },
      ]);

      const result = await service.getCategoryBreakdown(
        userId,
        3,
        2026,
        'cat-1,cat-2',
        'CREDIT',
        'merc',
      );

      expect(prisma.transaction.groupBy).toHaveBeenCalledWith({
        by: ['categoryId'],
        where: {
          userId,
          deletedAt: null,
          date: {
            gte: new Date(Date.UTC(2026, 2, 1, 0, 0, 0, 0)),
            lt: new Date(Date.UTC(2026, 3, 1, 0, 0, 0, 0)),
          },
          categoryId: { in: ['cat-1', 'cat-2'] },
          paymentMethod: 'CREDIT',
          OR: [
            { description: { contains: 'merc', mode: 'insensitive' } },
            { category: { name: { contains: 'merc', mode: 'insensitive' } } },
          ],
        },
        _sum: { amount: true },
        _count: { _all: true },
      });
      expect(prisma.category.findMany).toHaveBeenCalledWith({
        where: { id: { in: ['cat-1', 'cat-2'] } },
        select: { id: true, name: true, type: true },
      });
      expect(result).toEqual({
        data: [
          {
            categoryId: 'cat-1',
            categoryName: 'Alimentação',
            categoryType: 'EXPENSE',
            total: 300.5,
            count: 2,
          },
          {
            categoryId: 'cat-2',
            categoryName: 'Transporte',
            categoryType: 'EXPENSE',
            total: 100,
            count: 1,
          },
        ],
      });
    });

    it('deve retornar lista vazia quando não houver transações no agrupamento', async () => {
      prisma.transaction.groupBy.mockResolvedValue([]);

      const result = await service.getCategoryBreakdown(userId, 3, 2026);

      expect(result).toEqual({ data: [] });
      expect(prisma.category.findMany).not.toHaveBeenCalled();
    });
  });
});
