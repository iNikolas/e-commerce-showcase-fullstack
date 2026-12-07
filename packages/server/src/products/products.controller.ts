import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ProductResponseSchema, type ProductResponse } from 'shared/schemas';
import { ProductsService } from './products.service';

@ApiTags('products')
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @ApiOperation({ summary: 'List all products' })
  @ApiOkResponse({
    description: 'Returns all products with pricing and stock',
    standardSchema: ProductResponseSchema,
    isArray: true,
  })
  findAll(): Promise<ProductResponse[]> {
    return this.productsService.findAll();
  }
}
