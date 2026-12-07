import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  ApiErrorResponseSchema,
  CreateOrderSchema,
  OrderDetailsResponseSchema,
  OrderSummaryResponseSchema,
  SimulatePaymentSchema,
  type CreateOrderInput,
  type OrderDetailsResponse,
  type OrderSummaryResponse,
  type SimulatePaymentInput,
} from 'shared/schemas';
import { OrdersService } from './orders.service';

@ApiTags('orders')
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new order' })
  @ApiHeader({
    name: 'idempotency-key',
    required: false,
    description:
      'Client-generated key to safely replay order creation without duplicating stock deductions',
    example: 'order-req-1796643364617',
  })
  @ApiCreatedResponse({
    description: 'Order created and expiration scheduled',
    standardSchema: OrderDetailsResponseSchema,
  })
  @ApiBadRequestResponse({
    description: 'Validation, stock, currency, or coupon error',
    standardSchema: ApiErrorResponseSchema,
  })
  @ApiNotFoundResponse({
    description: 'Customer or product not found',
    standardSchema: ApiErrorResponseSchema,
  })
  create(
    @Body({ schema: CreateOrderSchema }) body: CreateOrderInput,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<OrderDetailsResponse> {
    return this.ordersService.create(body, idempotencyKey);
  }

  @Get()
  @ApiOperation({ summary: 'List all orders (newest first)' })
  @ApiOkResponse({
    description: 'List of orders',
    standardSchema: OrderSummaryResponseSchema,
    isArray: true,
  })
  findAll(): Promise<OrderSummaryResponse[]> {
    return this.ordersService.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get full details of a single order' })
  @ApiParam({
    name: 'id',
    description: 'Order UUID',
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiOkResponse({
    description: 'Order details with items and email logs',
    standardSchema: OrderDetailsResponseSchema,
  })
  @ApiBadRequestResponse({
    description: 'Invalid order UUID',
    standardSchema: ApiErrorResponseSchema,
  })
  @ApiNotFoundResponse({
    description: 'Order not found',
    standardSchema: ApiErrorResponseSchema,
  })
  findOne(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<OrderDetailsResponse> {
    return this.ordersService.findOne(id);
  }

  @Post(':id/pay')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Simulate a successful or failed payment attempt' })
  @ApiParam({
    name: 'id',
    description: 'Order UUID',
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiOkResponse({
    description: 'Updated order details',
    standardSchema: OrderDetailsResponseSchema,
  })
  @ApiBadRequestResponse({
    description: 'Invalid order UUID or payment outcome',
    standardSchema: ApiErrorResponseSchema,
  })
  @ApiConflictResponse({
    description: 'Order is already paid, refunded, or expired',
    standardSchema: ApiErrorResponseSchema,
  })
  @ApiNotFoundResponse({
    description: 'Order not found',
    standardSchema: ApiErrorResponseSchema,
  })
  simulatePayment(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body({ schema: SimulatePaymentSchema }) body: SimulatePaymentInput,
  ): Promise<OrderDetailsResponse> {
    return this.ordersService.simulatePayment(id, body);
  }

  @Post(':id/refund')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request a full refund for a paid order' })
  @ApiParam({
    name: 'id',
    description: 'Order UUID',
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiOkResponse({
    description: 'Refunded order details',
    standardSchema: OrderDetailsResponseSchema,
  })
  @ApiBadRequestResponse({
    description: 'Invalid order UUID',
    standardSchema: ApiErrorResponseSchema,
  })
  @ApiConflictResponse({
    description: 'Order is not eligible for refund',
    standardSchema: ApiErrorResponseSchema,
  })
  @ApiNotFoundResponse({
    description: 'Order not found',
    standardSchema: ApiErrorResponseSchema,
  })
  refund(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<OrderDetailsResponse> {
    return this.ordersService.refund(id);
  }
}
