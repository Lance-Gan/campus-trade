package com.campus.trade.service;

import com.campus.trade.entity.Goods;
import com.campus.trade.entity.GoodsOrder;
import com.campus.trade.entity.SysUser;
import com.campus.trade.enums.GoodsStatus;
import com.campus.trade.enums.OrderStatus;
import com.campus.trade.enums.Role;
import com.campus.trade.repository.AddressRepository;
import com.campus.trade.repository.GoodsOrderRepository;
import com.campus.trade.repository.GoodsRepository;
import com.campus.trade.repository.SysUserRepository;
import com.campus.trade.security.CurrentUser;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class OrderServiceTest {

    @Mock
    private GoodsOrderRepository orderRepository;

    @Mock
    private GoodsRepository goodsRepository;

    @Mock
    private AddressRepository addressRepository;

    @Mock
    private SysUserRepository sysUserRepository;

    @InjectMocks
    private OrderService orderService;

    @BeforeEach
    void setUp() {
        setCurrentUser(1L, "buyer");
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void shouldCancelWaitingSellerConfirmationOrder() {
        GoodsOrder order = createOrder(
                OrderStatus.WAIT_SELLER_CONFIRM
        );

        Goods goods = createGoods(
                GoodsStatus.RESERVED,
                false
        );

        mockOrderDependencies(order, goods);

        orderService.cancelOrder(order.getId());

        assertEquals(
                OrderStatus.CANCELLED,
                order.getStatus()
        );

        assertEquals(
                GoodsStatus.ON_SALE,
                goods.getStatus()
        );

        verify(orderRepository).save(order);
        verify(goodsRepository).save(goods);
    }

    @Test
    void shouldNotRelistSellerHiddenGoods() {
        GoodsOrder order = createOrder(
                OrderStatus.WAIT_SELLER_CONFIRM
        );

        Goods goods = createGoods(
                GoodsStatus.RESERVED,
                true
        );

        mockOrderDependencies(order, goods);

        orderService.cancelOrder(order.getId());

        assertEquals(
                OrderStatus.CANCELLED,
                order.getStatus()
        );

        assertEquals(
                GoodsStatus.RESERVED,
                goods.getStatus()
        );
    }

    @Test
    void shouldRejectCancellingWaitingReceiveOrder() {
        GoodsOrder order = createOrder(
                OrderStatus.WAIT_RECEIVE
        );

        when(orderRepository.findById(order.getId()))
                .thenReturn(Optional.of(order));

        IllegalStateException exception =
                assertThrows(
                        IllegalStateException.class,
                        () -> orderService.cancelOrder(order.getId())
                );

        assertEquals(
                "Delivered orders cannot be cancelled.",
                exception.getMessage()
        );
    }

    @Test
    void shouldRejectCancellingFinishedOrder() {
        GoodsOrder order = createOrder(
                OrderStatus.FINISHED
        );

        when(orderRepository.findById(order.getId()))
                .thenReturn(Optional.of(order));

        IllegalStateException exception =
                assertThrows(
                        IllegalStateException.class,
                        () -> orderService.cancelOrder(order.getId())
                );

        assertEquals(
                "Finished orders cannot be cancelled.",
                exception.getMessage()
        );
    }

    @Test
    void shouldRejectCancellingAnotherUsersOrder() {
        GoodsOrder order = createOrder(
                OrderStatus.WAIT_SELLER_CONFIRM
        );

        order.setBuyerId(20L);
        order.setSellerId(30L);

        when(orderRepository.findById(order.getId()))
                .thenReturn(Optional.of(order));

        IllegalArgumentException exception =
                assertThrows(
                        IllegalArgumentException.class,
                        () -> orderService.cancelOrder(order.getId())
                );

        assertEquals(
                "Only buyer or seller can cancel this order.",
                exception.getMessage()
        );
    }

    private GoodsOrder createOrder(
            OrderStatus status
    ) {
        GoodsOrder order = new GoodsOrder();

        order.setId(100L);
        order.setGoodsId(200L);
        order.setBuyerId(1L);
        order.setSellerId(2L);
        order.setStatus(status);
        order.setBuyerHidden(false);
        order.setSellerHidden(false);

        return order;
    }

    private Goods createGoods(
            GoodsStatus status,
            boolean sellerHidden
    ) {
        Goods goods = new Goods();

        goods.setId(200L);
        goods.setSellerId(2L);
        goods.setTitle("Test Goods");
        goods.setMainImage("");
        goods.setStatus(status);
        goods.setSellerHidden(sellerHidden);

        return goods;
    }

    private void mockOrderDependencies(
            GoodsOrder order,
            Goods goods
    ) {
        SysUser buyer = new SysUser();
        buyer.setId(1L);
        buyer.setUsername("buyer");

        SysUser seller = new SysUser();
        seller.setId(2L);
        seller.setUsername("seller");

        when(orderRepository.findById(order.getId()))
                .thenReturn(Optional.of(order));

        when(goodsRepository.findById(goods.getId()))
                .thenReturn(Optional.of(goods));

        when(orderRepository.save(any(GoodsOrder.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        when(goodsRepository.save(any(Goods.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        when(sysUserRepository.findById(1L))
                .thenReturn(Optional.of(buyer));

        when(sysUserRepository.findById(2L))
                .thenReturn(Optional.of(seller));
    }

    private void setCurrentUser(
            Long id,
            String username
    ) {
        CurrentUser currentUser = new CurrentUser(
                id,
                username,
                Role.USER
        );

        UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken(
                        currentUser,
                        null,
                        List.of()
                );

        SecurityContextHolder
                .getContext()
                .setAuthentication(authentication);
    }
}