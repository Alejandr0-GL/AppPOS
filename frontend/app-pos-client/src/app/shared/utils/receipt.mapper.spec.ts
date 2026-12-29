import { Order } from '../models/pos.models';
import { COMPANY_INFO } from '../config/company.config';
import {
  buildReceiptData,
  documentTypeLabel,
  isPendingPayment,
  normalizeOrderStatus,
  paymentMethodLabel,
  receiptChangeLabel,
  receiptReceivedLabel,
  receiptStatusStamp,
  statusLabel
} from './receipt.mapper';

function createOrder(overrides: Partial<Order> = {}): Order {
  return {
    orderId: 42,
    customerId: 7,
    sectionId: 1,
    section: { sectionId: 1, name: 'Lubricentro' },
    date: '2026-10-30T10:15:00',
    totalAmount: 119000,
    paymentMethod: 'CASH',
    receivedAmount: 120000,
    changeAmount: 1000,
    invoiceType: 'POS',
    status: 'COMPLETED',
    customer: {
      customerId: 7,
      name: 'Juan Pérez',
      documentNumber: '10203040',
      documentType: 'CC',
      address: 'Calle 10 # 20-30',
      city: 'Medellín',
      department: 'Antioquia',
      phone: '3001234567'
    },
    user: { userId: 1, username: 'admin' },
    details: [
      {
        orderDetailId: 1,
        productId: 10,
        quantity: 2,
        unitPrice: 50000,
        unitCost: 30000,
        employeeId: null,
        taxAmount: 19000,
        subtotal: 119000,
        product: { productId: 10, sku: 'SRV-ACEITE', barcode: null, name: 'Cambio de aceite' }
      }
    ],
    ...overrides
  } as Order;
}

describe('receipt.mapper', () => {
  it('arma el encabezado y los datos de la orden para el ticket', () => {
    const receipt = buildReceiptData(createOrder());

    expect(receipt.company.name).toBe(COMPANY_INFO.name);
    expect(receipt.company.nit).toBe(COMPANY_INFO.nit);
    expect(receipt.documentTitle).toBe('COTIZACIÓN');
    expect(receipt.orderNumber).toBe(42);
    expect(receipt.cashier).toBe('admin');
    expect(receipt.sectionName).toBe('Lubricentro');
    expect(receipt.customerName).toBe('Juan Pérez');
    expect(receipt.customerDocumentType).toBe('C.C.');
    expect(receipt.customerDocumentNumber).toBe('10203040');
  });

  it('calcula subtotal sin IVA, impuestos y total a pagar', () => {
    const receipt = buildReceiptData(createOrder());

    expect(receipt.subtotal).toBe(100000);
    expect(receipt.taxAmount).toBe(19000);
    expect(receipt.discount).toBe(0);
    expect(receipt.total).toBe(119000);
  });

  it('copia los ítems vendidos con su precio unitario y el valor de la línea sin impuesto', () => {
    const receipt = buildReceiptData(createOrder());

    expect(receipt.items.length).toBe(1);
    expect(receipt.items[0]).toEqual({
      quantity: 2,
      name: 'Cambio de aceite',
      sku: 'SRV-ACEITE',
      unitPrice: 50000,
      subtotal: 100000,
      taxAmount: 19000,
      taxLabel: 'IVA 19%'
    });
  });

  it('INV-01: factura electrónica muestra el IVA desglosado por tarifa', () => {
    const receipt = buildReceiptData(createOrder({
      invoiceType: 'ELECTRONIC',
      details: [
        { orderDetailId: 1, productId: 10, quantity: 2, unitPrice: 50000, unitCost: 0, taxAmount: 19000, appliedTaxPercentage: 19, taxName: 'IVA 19%', subtotal: 119000 },
        { orderDetailId: 2, productId: 11, quantity: 1, unitPrice: 20000, unitCost: 0, taxAmount: 0, appliedTaxPercentage: 0, taxName: null, subtotal: 20000 }
      ],
      totalAmount: 139000
    }));

    expect(receipt.showTax).toBe(true);
    expect(receipt.subtotal).toBe(120000);
    expect(receipt.taxBreakdown).toEqual([{ label: 'IVA 19%', base: 100000, amount: 19000 }]);
    expect(receipt.items[1].taxLabel).toBeNull();
  });

  it('ambos tipos de documento imprimen la cotización', () => {
    const electronic = buildReceiptData(createOrder({ invoiceType: 'ELECTRONIC' }));
    const pos = buildReceiptData(createOrder({ invoiceType: 'POS' }));

    expect(electronic.documentTitle).toBe('COTIZACIÓN');
    expect(pos.documentTitle).toBe('COTIZACIÓN');
  });

  it('INV-01: factura de venta sin impuesto no muestra IVA', () => {
    const receipt = buildReceiptData(createOrder({
      totalAmount: 100000,
      details: [{ orderDetailId: 1, productId: 10, quantity: 2, unitPrice: 50000, unitCost: 0, taxAmount: 0, subtotal: 100000 }]
    }));

    expect(receipt.showTax).toBe(false);
    expect(receipt.taxBreakdown).toEqual([]);
    expect(receipt.subtotal).toBe(100000);
  });

  it('INV-01: usa el nombre, documento y placa escritos en la venta (cliente no guardado)', () => {
    const receipt = buildReceiptData(createOrder({
      customerName: 'Taller ABC SAS',
      customerDocument: '900123456',
      vehiclePlate: 'ABC123',
      customer: { customerId: 3, name: 'Consumidor Final', documentNumber: '222222222222', documentType: 'CC', city: 'Medellín', department: 'Antioquia', address: 'No aplica' }
    }));
    expect(receipt.customerName).toBe('Taller ABC SAS');
    expect(receipt.customerDocumentNumber).toBe('900123456');
    expect(receipt.customerAddress).toBeNull();
    expect(receipt.vehiclePlate).toBe('ABC123');
  });

  it('mantiene efectivo recibido y cambio, y los deja nulos cuando no aplican', () => {
    const cash = buildReceiptData(createOrder());
    expect(cash.paymentMethod).toBe('Efectivo');
    expect(cash.receivedAmount).toBe(120000);
    expect(cash.changeAmount).toBe(1000);

    const transfer = buildReceiptData(createOrder({ paymentMethod: 'TRANSFER', receivedAmount: null, changeAmount: null }));
    expect(transfer.paymentMethod).toBe('Transferencia');
    expect(transfer.receivedAmount).toBeNull();
    expect(transfer.changeAmount).toBeNull();
  });

  it('usa datos por defecto cuando la orden no trae cliente ni productos relacionados', () => {
    const receipt = buildReceiptData(
      createOrder({
        customer: null,
        user: null,
        section: null,
        details: [{ orderDetailId: 9, productId: 99, quantity: 1, unitPrice: 15000, unitCost: 0, taxAmount: 0, subtotal: 15000 }]
      })
    );

    expect(receipt.customerName).toBe('Consumidor final');
    expect(receipt.customerDocumentNumber).toBe('Sin documento');
    expect(receipt.cashier).toBe('Cajero');
    expect(receipt.sectionName).toBe('Principal');
    expect(receipt.items[0].name).toBe('Producto #99');
    expect(receipt.items[0].sku).toBeNull();
  });

  it('traduce el tipo de comprobante y el método de pago', () => {
    expect(documentTypeLabel('ELECTRONIC')).toBe('COTIZACIÓN');
    expect(documentTypeLabel('POS')).toBe('COTIZACIÓN');
    expect(documentTypeLabel(undefined)).toBe('COTIZACIÓN');
    expect(paymentMethodLabel('CASH')).toBe('Efectivo');
    expect(paymentMethodLabel('transfer')).toBe('Transferencia');
    expect(paymentMethodLabel('CREDIT')).toBe('Crédito (pendiente)');
    expect(paymentMethodLabel('NEQUI')).toBe('NEQUI');
    expect(paymentMethodLabel(null)).toBe('No informado');
  });

  it('traduce los estados de la orden (POS-06)', () => {
    expect(statusLabel('COMPLETED')).toBe('Completada');
    expect(statusLabel('PAID')).toBe('Pagada');
    expect(statusLabel('PENDING')).toBe('Pendiente de pago');
    expect(statusLabel('CANCELLED')).toBe('Anulada');
    expect(statusLabel(null)).toBe('Sin estado');
    expect(statusLabel('OTRO')).toBe('OTRO');

    expect(isPendingPayment('PENDING')).toBe(true);
    expect(isPendingPayment('pending')).toBe(true);
    expect(isPendingPayment('PAID')).toBe(false);
    expect(isPendingPayment(null)).toBe(false);
  });

  it('normaliza el estado electrónico heredado al estado de pago', () => {
    expect(normalizeOrderStatus('PENDING_ELECTRONIC', 'CREDIT')).toBe('PENDING');
    expect(normalizeOrderStatus('PENDING_ELECTRONIC', 'CASH')).toBe('COMPLETED');
    expect(statusLabel(normalizeOrderStatus('PENDING_ELECTRONIC', 'CASH'))).toBe('Completada');
  });

  it('estampa el estado solo cuando la venta está pendiente o anulada', () => {
    expect(receiptStatusStamp('PENDING')).toBe('PENDIENTE DE PAGO');
    expect(receiptStatusStamp('CANCELLED')).toBe('DOCUMENTO ANULADO');
    expect(receiptStatusStamp('COMPLETED')).toBeNull();
    expect(receiptStatusStamp('PAID')).toBeNull();
  });

  it('muestra "Pendiente" en Recibido/Cambio mientras la venta a crédito no se cobra', () => {
    const money = (value: number) => `$ ${value}`;

    expect(receiptReceivedLabel({ status: 'PENDING', receivedAmount: 0 }, money)).toBe('Pendiente');
    expect(receiptChangeLabel({ status: 'PENDING', changeAmount: 0 }, money)).toBe('Pendiente');

    // Una vez cobrada (PAID) se muestran los montos reales.
    expect(receiptReceivedLabel({ status: 'PAID', receivedAmount: 120000 }, money)).toBe('$ 120000');
    expect(receiptChangeLabel({ status: 'PAID', changeAmount: 1000 }, money)).toBe('$ 1000');

    expect(receiptReceivedLabel({ status: 'COMPLETED', receivedAmount: null }, money)).toBe('No registrado');
    expect(receiptChangeLabel({ status: 'COMPLETED', changeAmount: null }, money)).toBe('-');
  });

  it('imprime la descripción escrita en los ítems "Otros" en lugar del nombre del producto', () => {
    const order = createOrder();
    order.details = [{ ...order.details[0], description: 'Bombillo H4' }, ...order.details.slice(1)];

    const receipt = buildReceiptData(order);

    expect(receipt.items[0].name).toBe('Bombillo H4');
    if (order.details.length > 1) {
      expect(receipt.items[1].name).toBe(order.details[1].product?.name);
    }
  });
});
